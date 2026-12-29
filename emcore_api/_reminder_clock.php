<?php
require_once __DIR__.'/_minutes_domain.php';

function rm_ok($value,$msg='تنظیمات یادآوری نامعتبر است',$code=422)
{
    if (!$value) throw new EmcoreHttpException($code,$msg);
}
function rm_num($x,$max,$min=0)
{
    rm_ok(is_int($x)||is_string($x));
    $s=emcore_minutes_digits($x);
    rm_ok(ctype_digit($s) && (int)$s>=$min && (int)$s<=$max,"عدد باید بین $min و $max باشد");
    return (int)$s;
}
function rm_local($unix)
{
    return (new DateTimeImmutable('@'.$unix))->setTimezone(new DateTimeZone('Asia/Tehran'));
}
function rm_utc($unix)
{
    return $unix===null?null:gmdate('Y-m-d H:i:s',$unix);
}
function rm_jalali($date)
{
    $year=(int)$date->format('Y')-621;
    foreach ([$year,$year-1] as $y) {
        $march=emcore_minutes_jalali_cal($y)['march'];
        $first=$date->setDate($y+621,3,$march)->setTime(0,0);
        if ($first<=$date) break;
    }
    $n=$first->diff($date)->days;
    return sprintf('%04d/%02d/%02d',$y,$n<186?1+intdiv($n,31):7+intdiv($n-186,30),
        1+($n<186?$n%31:($n-186)%30));
}
function rm_at($r,$i)
{
    if (($i && $r['freq']==='once') || ($r['count'] && $i>=$r['count'])) return null;
    $d=rm_local($r['anchor']);
    $step=$r['step']*$i;
    $clipped=false;
    if (in_array($r['freq'],['month','year'],true)) {
        [$y,$m,$day]=array_map('intval',explode('/',rm_jalali($d)));
        $index=$m-1+$step*($r['freq']==='month'?1:12);
        $y+=intdiv($index,12);
        if ($y>1499) return null;
        $m=1+$index%12;
        $limit=$m<=6?31:($m<12?30:(emcore_minutes_jalali_cal($y)['leap']===0?30:29));
        $clipped=$day>$limit;
        $fa=sprintf('%04d/%02d/%02d',$y,$m,min($day,$limit));
        $d=new DateTimeImmutable(emcore_minutes_date(null,$fa)[1].' '.$d->format('H:i'),$d->getTimezone());
    } elseif ($step) {
        $days=$step*($r['freq']==='week'?7:1);
        $d=$d->modify("+$days days");
    }
    if ($r['until'] && $d->getTimestamp()>$r['until']) return null;
    return ['at'=>$d->getTimestamp(),'label'=>rm_jalali($d).' '.$d->format('H:i'),'adjusted'=>$clipped];
}
function rm_minutes($v)
{
    $t=emcore_minutes_time($v);
    rm_ok($t,'ساعت الزامی است');
    return (int)substr($t,0,2)*60+(int)substr($t,3);
}
function rm_delay($start,$minutes,$calendar)
{
    if (!$calendar['working']) return $start+$minutes*60;
    $date=rm_local($start);
    for ($i=0;$i<1460;$i++) {
        $key=rm_jalali($date);
        $slot=$calendar['exceptions'][$key]??$calendar['week'][(int)$date->format('w')];
        $day=$date->setTime(0,0)->getTimestamp();
        if ($slot) {
            $from=max($day+60*$slot[0],$date->getTimestamp());
            $end=$day+60*$slot[1];
            if ($end>$from) {
                if ($from+60*$minutes<=$end) return $from+60*$minutes;
                $minutes-=intdiv($end-$from,60);
            }
        }
        $date=$date->modify('+1 day')->setTime(0,0);
    }
    throw new EmcoreHttpException(422,'تقویم کاری برای این فاصله بازهٔ کافی ندارد');
}
function rm_slot($value)
{
    if (!$value || $value==='-') return [];
    rm_ok(is_string($value));
    $a=explode('-',$value);
    rm_ok(count($a)===2);
    $from=rm_minutes($a[0]); $to=rm_minutes($a[1]);
    rm_ok($from<$to,'ساعت پایان باید بعد از شروع باشد');
    return [$from,$to];
}
function rm_calendar($v)
{
    rm_ok(is_array($v) && is_array($v['week']??null) && count($v['week'])===7);
    $week=array_map('rm_slot',array_values($v['week']));
    $working=!empty($v['working']);
    rm_ok(!$working || array_filter($week),'حداقل یک روز کاری انتخاب کنید');
    $exceptions=[];
    foreach (explode("\n",trim($v['exceptions']??'')) as $line) {
        if (!trim($line)) continue;
        $pair=preg_split('/\s+/',trim($line));
        rm_ok(count($pair)<=2 && count($exceptions)<370);
        $key=emcore_minutes_date(null,$pair[0])[0];
        $exceptions[$key]=rm_slot($pair[1]??'-');
    }
    return compact('working','week','exceptions');
}
