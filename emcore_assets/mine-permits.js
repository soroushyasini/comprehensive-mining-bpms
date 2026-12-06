(function ($) {
  'use strict';

  var dialog = document.getElementById('minePermitsDialog');
  if (!dialog) return;

  var endpoint = '/emcore_api/emcore_mine_permits.php';
  var list = $('#minePermitList'), message = $('#minePermitMessage'), upload = $('#minePermitUpload');
  var type = $('#minePermitType'), cadastre = $('#minePermitCadastre'), number = $('#minePermitNumber');
  var file = $('#minePermitFile'), save = $('#saveMinePermit'), close = $('#closeMinePermits');
  var fields = type.add(cadastre).add(number).add(file);
  var mineId, generation = 0, token = '', maxBytes = 0, uploading = false;
  var labels = {};
  type.find('option[value!=""]').each(function () { labels[this.value] = this.textContent; });

  function notice(text, error) {
    message.text(text).toggleClass('error', !!error).prop('hidden', !text);
  }

  function errorText(xhr, fallback) {
    return xhr.responseJSON && xhr.responseJSON.error || fallback;
  }

  function openImage(id) {
    var form = $('<form>').attr({ method: 'post', action: endpoint, target: '_blank', rel: 'noopener', hidden: true });
    $.each({action:'image', mine_id:mineId, id:id}, function (name, value) {
      form.append($('<input>').attr({type:'hidden', name:name}).val(value));
    });
    form.appendTo(document.body)[0].submit();
    form.remove();
  }

  function render(rows) {
    list.empty();
    if (!rows.length) {
      list.text('هنوز تصویری برای این معدن ثبت نشده است.');
      return;
    }
    var items = $('<div>').addClass('mine-permit-list').appendTo(list);
    rows.forEach(function (row) {
      var item = $('<article>').addClass('ec-card mine-permit-item').appendTo(items);
      $('<strong>').text(labels[row.permit_type] || row.permit_type).appendTo(item);
      $('<p>').text('کد کاداستر ').append($('<bdi>').text(row.cadastre_code))
        .append(document.createTextNode(' · شماره پروانه '), $('<bdi>').text(row.license_number)).appendTo(item);
      $('<button>').attr({type:'button', 'aria-label':'نمایش تصویر ' + row.original_filename})
        .addClass('ec-btn ec-small').text('نمایش تصویر').on('click', function () { openImage(row.id); }).appendTo(item);
    });
  }

  function loadPermits() {
    var request = generation;
    list.text('در حال دریافت مجوزها…');
    $.post(endpoint, {action:'list', mine_id:mineId}, function (response) {
      if (!dialog.open || request !== generation) return;
      token = response.csrf_token;
      maxBytes = Number(response.max_upload_bytes);
      upload.prop('hidden', !response.can_create || !response.storage_ready);
      if (response.can_create && !response.storage_ready) notice('مخزن تصاویر مجوزها در دسترس نیست.', true);
      $('#minePermitFileHint').text('JPEG یا PNG، حداکثر ' + window.EmcoreUI.fileSize(maxBytes));
      render(response.data);
    }, 'json').fail(function (xhr) {
      if (!dialog.open || request !== generation) return;
      list.empty();
      notice(errorText(xhr, 'دریافت مجوزها انجام نشد.'), true);
      $('<button>').attr('type','button').addClass('ec-btn').text('تلاش مجدد').on('click', function () {
        notice('');
        loadPermits();
      }).appendTo(list);
    });
  }

  $('#tableContainer').on('click', '.mine-permits-trigger', function () {
    generation += 1;
    mineId = this.getAttribute('data-mine-id');
    var mineName = $(this).closest('tr').find('.mine-name').text();
    $('#minePermitsTitle').text('مجوزها · ' + mineName);
    fields.val('');
    upload.prop('hidden', true);
    notice('');
    dialog.showModal();
    loadPermits();
  });

  function setUploading(active) {
    uploading = active;
    fields.add(save).add(close).prop('disabled', active);
  }

  close.on('click', function () { if (!uploading) dialog.close(); });
  dialog.addEventListener('cancel', function (event) { if (uploading) event.preventDefault(); });

  save.on('click', function () {
    if (uploading) return;
    for (var index = 0; index < fields.length; index += 1) {
      if (!fields[index].reportValidity()) return;
    }
    var selected = file[0].files[0], code = $.trim(cadastre.val()), license = $.trim(number.val());
    if (!code || !license) {
      notice('کد کاداستر و شماره پروانه را وارد کنید.', true);
      return;
    }
    if (!selected || !/\.(jpe?g|png)$/i.test(selected.name) || !selected.size || selected.size > maxBytes) {
      notice('یک تصویر JPEG یا PNG در اندازهٔ مجاز انتخاب کنید.', true);
      return;
    }
    var data = new FormData();
    $.each({action:'upload', mine_id:mineId, permit_type:type.val(), cadastre_code:code,
      license_number:license, csrf_token:token, file:selected}, function (key, value) { data.append(key, value); });
    setUploading(true);
    notice('در حال بارگذاری تصویر…');
    $.ajax({url:endpoint, type:'POST', data:data, dataType:'json', contentType:false, processData:false})
      .done(function (response) {
        file.val('');
        notice(response.replayed ? 'این تصویر با همین مشخصات از قبل ثبت شده است.' : 'تصویر مجوز ثبت شد.');
        loadPermits();
      }).fail(function (xhr) {
        notice(errorText(xhr, 'بارگذاری تصویر انجام نشد.'), true);
      }).always(function () { setUploading(false); });
  });
}(window.jQuery));
