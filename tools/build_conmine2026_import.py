"""Build a private, additive SQL package from the reviewed Conmine inventory."""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
import zipfile

from PIL import Image
from build_business_cards_manifest import locality, normalize
from build_business_cards_package import insert, json_text, normalized

REPO = Path(__file__).resolve().parents[1]
COLLECTORS = {'یاسینی': 'yasini', 'حشمتی': 'heshmati', 'علیزاده': 'alizadeh'}
MAIL = r'[a-zA-Z0-9.!#$%&\x27*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+'
NUMBER = r'(?<!\d)(?:\+?\d[\d ()-]{5,}\d)(?!\d)'
URL = r'(?i)(?:https?://|www\.)[^\s؛،,]+|(?<![@\w])(?:[a-z0-9-]+\.)+[a-z]{2,}(?:/[^\s؛،,]*)?'
CITIES = {'اصفهان':'IR','کرج':'IR','اراک':'IR','زنجان':'IR','یزد':'IR','شیراز':'IR',
          'قزوین':'IR','کرمان':'IR','قم':'IR','شاهرود':'IR','اهواز':'IR','بندرعباس':'IR',
          'شمس‌آباد':'IR','عجمان':'AE','کراچی':'PK','shenyang':'CN','isfahan':'IR'}
TABLES = {'cards':'emcore_business_cards','points':'emcore_business_card_contact_points',
          'locations':'emcore_business_card_locations','files':'emcore_business_card_files',
          'sources':'emcore_business_card_source_records'}
TEMPS = [*['cm_'+name for name in TABLES], 'cm_tags','cm_choices','cm_hits','cm_match_rollup',
         'cm_source_rollup','cm_decisions','cm_repeated_target','cm_targets']
CHILDREN = {
    'points':'kind,label,raw_value,normalized_value,sort_order',
    'locations':'label,country_code,city,address,accuracy,sort_order',
    'files':'original_filename,stored_filename,mime_type,size_bytes,width,height,sha256,request_id,payload_hash',
}
CORE = 'contact_name,organization_name,contact_key,organization_key,job_title,business_country_code,activity,notes,review_status,record_origin,create_request_id,create_payload_hash'


def digest(text):
    return sha256(text.encode('utf-8')).hexdigest()


def trim(text):
    return text.strip().rstrip('.؛').strip()


def useful(text):
    return bool(text) and not re.match(r'^(?:نامشخص|نام .*ناخوانا|روی کارت |در (?:این )?تصویر|خوانا نیست|درج نشده|شماره روی کارت)',text)


def first_part(text):
    return trim(re.split(r'[؛;]',text,1)[0])


def display_identity(text):
    if text and re.search(r'[\u0600-\u06ff]', text):
        # Keep the alternate Latin spelling in source/notes, not in the primary name.
        text = re.sub(r'\s*\([\x20-\x7e]*[A-Za-z][\x20-\x7e]*\)$','',text).strip()
    return text or None


def get_location(text):
    for city, code in CITIES.items():
        if re.search(r'(?<!\w)'+re.escape(city)+r'(?!\w)', text, re.I):
            return city,code
    return locality(text)


def payload(candidate, sources):
    main = next((s for s in sources if s.get('entry') == candidate['key']), sources[0])
    fields = main['fields'] if isinstance(main['fields'],list) else []
    org = next((first_part(v) for k,v in fields if k.startswith(('شرکت','سازمان','نام شرکت','نام مجموعه','نام/لوگو','برند/')) and useful(v)),None)
    name, role = None, None
    for k,v in fields:
        if k in ('نام و سمت','نام و تخصص','نام تماس','نام شخص','نام','نام و سمت مرتبط','نام و اطلاعات تماس',
                  'نام شخص و تلفن','نام شخص و ایمیل','نام/برند','مسئول فروش') and useful(v):
            # Do not split parenthesized alternate names/job titles.
            bits = re.split(r'[,،؛](?![^()]*\))', v, maxsplit=1)
            proposed=trim(bits[0])
            if re.search(r'^عبارت |نام کوچک|ناخوانا|خوانده نمی‌شود|نامطمئن',proposed): continue
            name = proposed; role = trim(bits[1]) if len(bits)==2 and k in ('نام و سمت','نام و تخصص','نام و سمت مرتبط') else k if k=='مسئول فروش' else None
            break
    title_parts = candidate['title'].split(' — ',1)
    org = org or (title_parts[0] if title_parts[0] != name else None)
    overrides = candidate.get('photo_based_fields',{})
    name = overrides.get('contact_name',name)
    org = overrides.get('organization_name',org)
    role = overrides.get('job_title',role)
    if candidate['key']=='alizadeh:25' and not name:
        name=org
    name,org=display_identity(name),display_identity(org)
    if candidate['key']=='heshmati:15':
        org='پارچین ماشین / تکران تایر پارس'
    notes=[]; activity=[]; points={}; locations={}; business_country=None

    def point(kind, value, label):
        raw = trim(value)
        if not raw or len(raw)>1000:
            return
        n=normalized(raw)
        if kind in ('mobile','phone','fax'):
            n=re.sub(r'\D','',normalize(raw)) if re.fullmatch(r'\+?[\d ()-]+',normalize(raw)) and not re.search(r'-\d{1,2}$',normalize(raw)) else None
            if n and not 7<=len(n)<=15: n=None
        elif kind=='website': n=re.sub(r'^https?://','',n).rstrip('/')
        points.setdefault((kind,n or raw),dict(kind=kind,label=label,raw_value=raw,normalized_value=n))

    def location(label, value):
        if useful(value):
            city,country=get_location(value)
            locations.setdefault(trim(value),dict(label=label,country_code=country,city=city,address=trim(value),accuracy='unknown'))

    for src in sources:
        if not isinstance(src['fields'],list): continue
        for k,v in src['fields']:
            if k in ('تصویر','برچسب'): continue
            if k.startswith(('نشانی','دفتر ','مکان درج‌شده')): location(k,v)
            if k in ('کشور','کشور تجاری') and not business_country: business_country=get_location(v)[1]
            if k.startswith(('خدمات','فعالیت','حوزه','محصولات','قابلیت')) and v not in activity: activity.append(v)
            uncertain = bool(re.search(r'ناخوانا|نامطمئن|اطمینان متوسط|نیازمند تأیید|حدوداً|خط خورده|مشکوک',v))
            if not uncertain:
                if 'ایمیل' in k or 'اطلاعات تماس' in k:
                    for e in re.findall(MAIL,v): point('email',e,k)
                if 'وب' in k:
                    for u in re.findall(URL,re.sub(MAIL,' ',v)): point('website',u,k)
                if 'تلفن' in k or 'همراه' in k or 'فکس' in k:
                    kind='mobile' if 'همراه' in k else 'fax' if 'فکس' in k and 'تلفن' not in k else 'phone'
                    for number in re.findall(NUMBER,normalize(v)):
                        d=re.sub(r'\D','',number)
                        if 7<=len(d)<=15 and not re.search(r'-\d{1,2}$',number):
                            point('mobile' if re.match(r'^(?:09|989)\d{9}$',d) else kind,number,k)
                if 'اینستاگرام' in k or 'تلگرام' in k:
                    for handle in re.findall(r'@[a-zA-Z0-9._]+',v): point('messenger',handle,k)
            note=k+': '+v
            if note not in notes: notes.append(note)
    if candidate['key']=='heshmati:25':
        points={k:p for k,p in points.items() if p['kind'] not in ('mobile','phone')}
    for kind in ('email','website','mobile','phone','fax'):
        for val in overrides.get(kind,[]): point(kind,val,None)
    if overrides.get('address'): location('نشانی',overrides['address'])
    for extra in (candidate.get('grouping_note'),overrides.get('notes')):
        if extra: notes.append(extra)
    return dict(contact_name=name,organization_name=org,contact_key=normalized(name),organization_key=normalized(org),
                job_title=role,business_country_code=business_country,activity='\n'.join(activity) or None,
                notes='\n'.join(notes) or None,review_status='needs_review',record_origin='imported'),list(points.values()),list(locations.values())


def source_sections(manifest, root):
    documents={}
    for src in manifest['source_records'].values():
        name=src['document']
        if name not in documents:
            path=(root/name).resolve()
            if not path.is_relative_to(root.resolve()): raise ValueError('Document outside source root')
            raw=path.read_text(encoding='utf-8-sig')
            documents[name]={int(m.group(1)):m.group(0) for m in re.finditer(r'^## (\d+)\. .*?(?=^## \d+\. |\Z)',raw,re.M|re.S)}
    return documents


def candidate_sources(candidate, manifest, documents):
    out=[]
    for entry in candidate['source_records']:
        s=manifest['source_records'][entry]
        raw=documents[s['document']][s['section']]
        if not raw.splitlines()[0].endswith(s['title']): raise ValueError('Source heading changed: '+entry)
        out.append(dict(s,entry=entry,raw=raw))
    if candidate.get('photo_source_key'):
        s=manifest['photo_source_records'][candidate['photo_source_key']]
        out.append(dict(s,verified_photo=s['photo'],raw=json_text(s['fields'])))
    for s in candidate.get('additional_photos',[]):
        out.append(dict(s,source_key='conmine2026:photo:'+s['photo'],verified_photo=s['photo'],fields=[],raw=s['reason']))
    return out


def prefixed(columns, prefix):
    return ','.join(prefix+'.'+x for x in columns.split(','))


def make_staging(data):
    return '\n'.join([*['DROP TEMPORARY TABLE IF EXISTS '+n+';' for n in TEMPS],
        *[f'CREATE TEMPORARY TABLE cm_{k} LIKE {v};' for k,v in TABLES.items()],
        'CREATE TEMPORARY TABLE cm_tags (seq INT UNSIGNED NOT NULL, collector VARCHAR(64) NOT NULL, PRIMARY KEY(seq,collector)) ENGINE=InnoDB;',
        'CREATE TEMPORARY TABLE cm_choices (seq INT UNSIGNED PRIMARY KEY, card_id BIGINT UNSIGNED NULL) ENGINE=InnoDB;',
        '-- Optional reviewed decisions: NULL creates new; a number links that existing card ID.',
        '-- INSERT INTO cm_choices(seq,card_id) VALUES (PACKAGE_SEQ, EXISTING_CARD_ID_OR_NULL);',
        *data, (REPO/'tools/conmine2026_classify.sql').read_text(encoding='utf-8')])


def result_sql():
    return """SELECT @emcore_cm_plan AS plan_hash,
 COALESCE(SUM(decision='new'),0) AS new_cards,COALESCE(SUM(decision='link'),0) AS link_existing,
 COALESCE(SUM(decision='already_imported'),0) AS already_imported,
 COALESCE(SUM(decision NOT IN ('new','link','already_imported')),0) AS needs_review
 FROM cm_decisions;
SELECT seq,decision,existing_id,possible_ids,contact_name,organization_name,
 IF(decision='new',stored_filename,NULL) AS file_to_copy, IF(decision='new',sha256,NULL) AS file_sha256
 FROM cm_decisions ORDER BY seq;"""


def make_import(package_hash, staging):
    proc='emcore_conmine_import_'+package_hash[:12]
    cleanup='\n'.join('DROP TEMPORARY TABLE IF EXISTS '+name+';' for name in TEMPS)
    child_sql=[]
    for k, cols in CHILDREN.items():
        actor_col=',uploaded_by_usr_uid' if k=='files' else ''
        actor_val=',v_actor' if k=='files' else ''
        child_sql.append(f'INSERT INTO {TABLES[k]} (card_id,{cols}{actor_col})\n'
            f"SELECT m.card_id,{prefixed(cols,'p')}{actor_val} FROM cm_{k} p JOIN cm_targets m ON m.seq=p.card_id WHERE m.decision='new';")
    seeds = [insert('emcore_business_card_exhibitions',dict(code='conmine2026',title='Conmine 2026')).replace('INSERT INTO','INSERT IGNORE INTO',1)]
    seeds += [insert('emcore_business_card_collectors',dict(code=code,display_name=name)).replace('INSERT INTO','INSERT IGNORE INTO',1) for name,code in COLLECTORS.items()]
    return f"""-- Apply migration 020 once. Edit the two placeholders after DRY_RUN.sql and file copy.
SET NAMES utf8mb4;
SET SESSION group_concat_max_len=65535;
SET @emcore_cm_package='{package_hash}';
SET @emcore_cm_actor='REPLACE_WITH_ACTIVE_USER_UID';
SET @emcore_cm_expected_plan='REPLACE_WITH_DRY_RUN_PLAN_HASH';
DELIMITER $$
DROP PROCEDURE IF EXISTS {proc}$$
CREATE PROCEDURE {proc}() SQL SECURITY INVOKER
BEGIN
DECLARE v_actor CHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
DECLARE v_batch BIGINT UNSIGNED; DECLARE v_lock INT DEFAULT 0;
DECLARE v_new INT DEFAULT 0; DECLARE v_link INT DEFAULT 0; DECLARE v_skip INT DEFAULT 0; DECLARE v_hold INT DEFAULT 0;
DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
 ROLLBACK;
 IF v_lock=1 THEN DO RELEASE_LOCK('emcore_business_cards_import'); END IF;
 {cleanup}
 RESIGNAL;
END;
IF @emcore_cm_actor IS NULL OR CHAR_LENGTH(@emcore_cm_actor)<>32 OR NOT EXISTS(
 SELECT 1 FROM USERS WHERE BINARY USR_UID=BINARY @emcore_cm_actor AND USR_STATUS='ACTIVE') THEN
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Set emcore_cm_actor to an active ProcessMaker UID';
END IF;
SET v_actor=@emcore_cm_actor;
IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='emcore_business_card_files'
 AND column_name IN ('thumbnail_filename','thumbnail_sha256') AND is_nullable='NO') THEN
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Apply business-card migration 015 before import';
END IF;
SELECT GET_LOCK('emcore_business_cards_import',0) INTO v_lock;
IF v_lock IS NULL OR v_lock<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Another business-card import is running'; END IF;
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;
START TRANSACTION;
{staging}
IF EXISTS(SELECT 1 FROM cm_choices o LEFT JOIN cm_cards c ON c.id=o.seq WHERE c.id IS NULL) THEN
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Unknown package sequence in cm_choices';
END IF;
IF @emcore_cm_expected_plan IS NULL OR @emcore_cm_plan IS NULL OR BINARY @emcore_cm_expected_plan<>BINARY @emcore_cm_plan THEN
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Dry-run plan mismatch; run DRY_RUN.sql again and check files';
END IF;
SELECT COALESCE(SUM(decision='new'),0),COALESCE(SUM(decision='link'),0),COALESCE(SUM(decision='already_imported'),0),
 COALESCE(SUM(decision NOT IN ('new','link','already_imported')),0) INTO v_new,v_link,v_skip,v_hold FROM cm_decisions;
IF EXISTS(SELECT 1 FROM cm_decisions d JOIN emcore_business_card_files f ON f.stored_filename=d.stored_filename WHERE d.decision='new') THEN
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='A proposed filename already exists in storage metadata';
END IF;
IF v_new+v_link>0 THEN
 {' '.join(seeds)}
 INSERT INTO emcore_business_card_import_batches(source_hash,actor_usr_uid,imported_count,skipped_count,changed_count,completed_at)
 VALUES(@emcore_cm_package,v_actor,v_new,v_skip+v_hold,v_link,NOW());
 SET v_batch=LAST_INSERT_ID();
 INSERT INTO emcore_business_cards ({CORE},created_by_usr_uid,updated_by_usr_uid)
 SELECT {prefixed(CORE,'p')},v_actor,v_actor FROM cm_cards p JOIN cm_decisions d ON d.seq=p.id WHERE d.decision='new';
 CREATE TEMPORARY TABLE cm_targets (seq INT UNSIGNED PRIMARY KEY, card_id BIGINT UNSIGNED NOT NULL, decision VARCHAR(20) NOT NULL) ENGINE=InnoDB;
 INSERT INTO cm_targets SELECT d.seq,d.existing_id,'link' FROM cm_decisions d WHERE d.decision='link';
 INSERT INTO cm_targets SELECT p.id,c.id,'new' FROM cm_cards p JOIN cm_decisions d ON d.seq=p.id
 JOIN emcore_business_cards c ON c.created_by_usr_uid=v_actor AND c.create_request_id=p.create_request_id WHERE d.decision='new';
 IF (SELECT COUNT(*) FROM cm_targets)<>v_new+v_link THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Target map count mismatch'; END IF;
 {' '.join(child_sql)}
 INSERT INTO emcore_business_card_source_records(card_id,batch_id,source_key,raw_text,extracted_data,image_relative_path,content_hash)
 SELECT m.card_id,v_batch,p.source_key,p.raw_text,p.extracted_data,p.image_relative_path,p.content_hash
 FROM cm_sources p JOIN cm_targets m ON m.seq=p.card_id;
 INSERT INTO emcore_business_card_collections(card_id,exhibition_code,collector_code,batch_id,created_by_usr_uid)
 SELECT m.card_id,'conmine2026',t.collector,v_batch,v_actor FROM cm_tags t JOIN cm_targets m ON m.seq=t.seq
 LEFT JOIN emcore_business_card_collections old ON old.card_id=m.card_id AND old.exhibition_code='conmine2026' AND old.collector_code=t.collector
 WHERE old.card_id IS NULL;
 INSERT INTO emcore_audit_log(request_id,actor_usr_uid,module_key,action,entity_type,entity_id,after_data,metadata)
 SELECT REPLACE(UUID(),'-',''),v_actor,'business_cards',IF(m.decision='new','create','link'),'business_card',m.card_id,
  JSON_OBJECT('id',m.card_id,'exhibition','conmine2026','decision',m.decision),
  JSON_OBJECT('operation','conmine2026_import','batch_id',v_batch,'package_hash',@emcore_cm_package,'seq',m.seq)
 FROM cm_targets m;
END IF;
COMMIT;
DO RELEASE_LOCK('emcore_business_cards_import'); SET v_lock=0;
SELECT v_new AS imported_cards,v_link AS linked_cards,v_skip AS already_imported,v_hold AS needs_review,v_batch AS batch_id;
SELECT seq,decision,possible_ids,contact_name,organization_name FROM cm_decisions
 WHERE decision NOT IN ('new','link','already_imported') ORDER BY seq;
{cleanup}
END$$
DELIMITER ;
CALL {proc}();
DROP PROCEDURE {proc};
"""


def build(review, source, output):
    manifest=json.loads((review/'review_manifest.json').read_text(encoding='utf-8'))
    if manifest['event']['code']!='conmine2026' or len(manifest['candidates'])!=114:
        raise ValueError('Unexpected review manifest')
    documents=source_sections(manifest,source)
    out_images=output/'business_cards_storage'
    out_images.mkdir(parents=True,exist_ok=False)
    data=[]; index=[]; counts=defaultdict(int)
    for seq,candidate in enumerate(manifest['candidates'],1):
        sources=candidate_sources(candidate,manifest,documents)
        card,points,locations=payload(candidate,sources)
        for key in ('contact_name','organization_name','contact_key','organization_key','job_title'):
            if card[key] and len(card[key])>500: raise ValueError(f'Card {seq}: {key} too long')
        canonical=next((s['source_key'] for s in sources if s.get('entry')==candidate['key']),sources[0]['source_key'])
        raw_image=(review/candidate['primary_image']).resolve()
        if not raw_image.is_relative_to(review.resolve()): raise ValueError('Image escapes review folder')
        image_hash=sha256(raw_image.read_bytes()).hexdigest()
        if image_hash!=candidate['image_sha256']: raise ValueError('Image hash mismatch')
        with Image.open(raw_image) as im:
            im.load(); width,height=im.size; mime,ext={'JPEG':('image/jpeg','.jpg'),'PNG':('image/png','.png')}[im.format]
        size=raw_image.stat().st_size
        if width*height>40_000_000 or size>10_485_760: raise ValueError('Image exceeds limits')
        filename=digest('conmine2026:image:'+canonical+':'+image_hash)[:32]+ext
        shutil.copyfile(raw_image,out_images/filename)
        card.update(create_request_id=digest('conmine2026:card:'+canonical)[:32],create_payload_hash=digest(json_text(card)))
        data.append(insert('cm_cards',dict(id=seq,**card,created_by_usr_uid='package-source',updated_by_usr_uid='package-source')))
        data.append(insert('cm_files',dict(id=seq,card_id=seq,original_filename=Path(candidate['original_photo']).name,
            stored_filename=filename,mime_type=mime,size_bytes=size,width=width,height=height,sha256=image_hash,
            request_id=digest('conmine2026:file:'+canonical)[:32],payload_hash=image_hash,uploaded_by_usr_uid='package-source')))
        for kind, entries in [('points',points),('locations',locations)]:
            for sort_order,item in enumerate(entries):
                counts[kind]+=1
                data.append(insert('cm_'+kind,dict(id=counts[kind],card_id=seq,**item,sort_order=sort_order)))
        for src in sources:
            counts['sources']+=1
            evidence={k:v for k,v in src.items() if k!='raw'}
            evidence['reviewed_card_key']=candidate['key']
            evidence['selected_image_sha256']=image_hash
            evidence['photo_based_fields']=candidate.get('photo_based_fields',{})
            data.append(insert('cm_sources',dict(id=counts['sources'],card_id=seq,batch_id=0,source_key=src['source_key'],
                raw_text=src['raw'],extracted_data=json_text(evidence),image_relative_path=src.get('verified_photo'),
                content_hash=digest(src['raw']+'\n'+json_text(evidence)))))
        for name in candidate['collectors']:
            counts['tags']+=1
            data.append(insert('cm_tags',dict(seq=seq,collector=COLLECTORS[name])))
        index.append({'seq':seq,'title':candidate['title'],'collectors':candidate['collectors'],
                      'file':filename,'sha256':image_hash,'source_key':canonical,'card':card,
                      'contact_points':points,'locations':locations})
    package_hash=digest('\n'.join(data)+(REPO/'tools/conmine2026_classify.sql').read_text(encoding='utf-8'))
    staging=make_staging(data)
    dry=f"SET NAMES utf8mb4;\nSET SESSION group_concat_max_len=65535;\nSET @emcore_cm_package='{package_hash}';\n"+staging+'\n'+result_sql()+'\n'
    (output/'DRY_RUN.sql').write_text(dry,encoding='utf-8')
    (output/'IMPORT.sql').write_text(make_import(package_hash,staging),encoding='utf-8')
    (output/'020_emcore_business_card_exhibitions.sql').write_bytes((REPO/'database/migrations/020_emcore_business_card_exhibitions.sql').read_bytes())
    (output/'package_index.json').write_text(json.dumps({'package_hash':package_hash,'cards':index,'counts':dict(counts)},ensure_ascii=False,indent=2),encoding='utf-8')
    (output/'SHA256SUMS.txt').write_text(''.join(r['sha256']+'  business_cards_storage/'+r['file']+'\n' for r in index),encoding='utf-8')
    shutil.copyfile(review/'review_manifest.json',output/'review_manifest.json')
    shutil.copyfile(REPO/'docs/BUSINESS_CARDS_CONMINE_IMPORT.md',output/'README_FA.md')
    with zipfile.ZipFile(output.with_suffix('.zip'),'x',compression=zipfile.ZIP_DEFLATED,compresslevel=1) as archive:
        for path in sorted(output.rglob('*')):
            if path.is_file(): archive.write(path,path.relative_to(output.parent).as_posix())
    print(json_text({'cards':len(index),'files':len(list(out_images.iterdir())),**counts,'package_hash':package_hash}))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--review',type=Path,required=True)
    parser.add_argument('--source-root',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    args=parser.parse_args()
    if args.output.exists() or args.output.with_suffix('.zip').exists(): raise SystemExit('Output already exists')
    build(args.review,args.source_root,args.output)
