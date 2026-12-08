/**
 * 올리브영 유니버설 IP 콜라보 대시보드 — 공유 저장소
 *
 * 이 스크립트는 "링크를 받은 사람들이 같은 내용을 함께 고치는" 저장소 역할을 합니다.
 * 데이터는 내 구글 드라이브의 폴더 하나에 JSON 파일로 쌓입니다. (바깥 업체가 내 드라이브를 보지는 못합니다)
 *
 * 배포 방법은 같은 폴더의 "공유저장소 만드는 법.md" 를 보세요.
 * 아래 CODE 만 내가 쓸 수정 코드로 바꾸면 됩니다.
 */

var CODE       = '여기에_수정코드';      // 편집·저장할 때 입력해야 하는 코드
var FOLDER     = '올리브영 대시보드 공유저장소';
var KEEP       = 30;                     // 보관할 이전 버전 개수

/* ===================== 저장 위치 ===================== */
function folder_() {
  var it = DriveApp.getFoldersByName(FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER);
}
function fileNamed_(name) {
  var it = folder_().getFilesByName(name);
  return it.hasNext() ? it.next() : null;
}
function writeFile_(name, text) {
  var f = fileNamed_(name);
  if (f) { f.setContent(text); return f; }
  return folder_().createFile(name, text, MimeType.PLAIN_TEXT);
}
function state_() {
  var p = PropertiesService.getScriptProperties();
  return { rev: Number(p.getProperty('rev') || 0), at: Number(p.getProperty('at') || 0) };
}
function setState_(rev, at) {
  PropertiesService.getScriptProperties().setProperties({ rev: String(rev), at: String(at) });
}

/* ===================== 응답 ===================== */
function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ===================== 읽기 (코드 없이 누구나) ===================== */
function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'load';
  var st = state_();
  try {
    if (action === 'rev') {
      return out_({ ok: true, rev: st.rev, at: st.at });
    }
    if (action === 'history') {
      var list = [];
      var files = folder_().getFiles();
      while (files.hasNext()) {
        var f = files.next(), m = /^backup-(\d+)\.json$/.exec(f.getName());
        if (m) list.push({ rev: Number(m[1]), at: f.getLastUpdated().getTime(), size: f.getSize() });
      }
      list.sort(function (a, b) { return b.rev - a.rev; });
      return out_({ ok: true, rev: st.rev, list: list.slice(0, KEEP) });
    }
    if (action === 'backup') {
      var bf = fileNamed_('backup-' + Number(e.parameter.rev) + '.json');
      if (!bf) return out_({ ok: false, error: 'notfound' });
      return out_({ ok: true, rev: Number(e.parameter.rev), data: JSON.parse(bf.getBlob().getDataAsString()) });
    }
    var cur = fileNamed_('current.json');
    if (!cur) return out_({ ok: true, rev: 0, at: 0, data: null });
    return out_({ ok: true, rev: st.rev, at: st.at, data: JSON.parse(cur.getBlob().getDataAsString()) });
  } catch (err) {
    return out_({ ok: false, error: 'server', message: String(err) });
  }
}

/* ===================== 쓰기 (코드 필요) ===================== */
function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); }
  catch (err) { return out_({ ok: false, error: 'badrequest' }); }

  if (String(body.code || '') !== CODE) return out_({ ok: false, error: 'code' });
  if (body.action === 'auth') return out_({ ok: true });

  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); }
  catch (err) { return out_({ ok: false, error: 'busy' }); }

  try {
    var st = state_();

    if (body.action === 'restore') {
      var bf = fileNamed_('backup-' + Number(body.rev) + '.json');
      if (!bf) return out_({ ok: false, error: 'notfound' });
      var text = bf.getBlob().getDataAsString();
      var cur0 = fileNamed_('current.json');
      if (cur0) writeFile_('backup-' + st.rev + '.json', cur0.getBlob().getDataAsString());
      writeFile_('current.json', text);
      var nrev = st.rev + 1, nat = Date.now();
      setState_(nrev, nat);
      prune_();
      return out_({ ok: true, rev: nrev, at: nat, data: JSON.parse(text) });
    }

    if (body.action !== 'save') return out_({ ok: false, error: 'badrequest' });

    /* 다른 사람이 먼저 저장했으면 덮어쓰지 않고 알려 줍니다. */
    if (body.rev != null && Number(body.rev) !== st.rev && !body.force) {
      var cur1 = fileNamed_('current.json');
      return out_({
        ok: false, error: 'conflict', rev: st.rev, at: st.at,
        data: cur1 ? JSON.parse(cur1.getBlob().getDataAsString()) : null
      });
    }

    var json = JSON.stringify(body.data);
    var prev = fileNamed_('current.json');
    if (prev) writeFile_('backup-' + st.rev + '.json', prev.getBlob().getDataAsString());
    writeFile_('current.json', json);
    var rev2 = st.rev + 1, at2 = Date.now();
    setState_(rev2, at2);
    prune_();
    return out_({ ok: true, rev: rev2, at: at2 });
  } catch (err2) {
    return out_({ ok: false, error: 'server', message: String(err2) });
  } finally {
    lock.releaseLock();
  }
}

/* 오래된 백업을 정리합니다. */
function prune_() {
  var list = [], files = folder_().getFiles();
  while (files.hasNext()) {
    var f = files.next(), m = /^backup-(\d+)\.json$/.exec(f.getName());
    if (m) list.push({ rev: Number(m[1]), file: f });
  }
  list.sort(function (a, b) { return b.rev - a.rev; });
  for (var i = KEEP; i < list.length; i++) list[i].file.setTrashed(true);
}

/* 배포 전에 한 번 눌러 확인하는 용도입니다. */
function 설치확인() {
  var f = folder_();
  Logger.log('폴더: ' + f.getName() + ' / ' + f.getUrl());
  Logger.log('현재 버전: ' + state_().rev);
  Logger.log(CODE === '여기에_수정코드' ? '※ CODE 를 아직 안 바꿨습니다!' : '수정 코드 설정됨');
}
