// 패치 시뮬레이터: 고른 패치 코드를 격리된 화면(sandbox iframe) 안에서 실행하고
// 숨겨진 테스트 입력을 넣어 통과·실패를 판정한다. 테스트 입력 자체는 화면에 보이지 않는다.

let seq = 0;

export function buildPatchDoc(id, harness, code, probes) {
  const esc = (s) => String(s).replace(/<\/(script)/gi, '<\\/$1');
  const head = `
    window.__al = 0;
    var __id = ${id};
    function __post(m) { try { parent.postMessage(Object.assign({ ds: 1, id: __id }, m), '*'); } catch (e) {} }
    window.alert = function () { window.__al++; };
    window.confirm = function () { return true; };
    window.prompt = function () { return ''; };
    window.onerror = function (msg) { __post({ t: 'err', msg: String(msg) }); return true; };
    function R(k, ok) { __post({ t: 'r', k: k, ok: !!ok }); }
  `;
  const blocks = probes.map((p, i) => (p ? `document.getElementById('__h').innerHTML = __harness;\ntry {\n${p}\n} catch (e) { R(${i}, false); }` : '')).join('\n');
  const run = `
    var __harness = ${JSON.stringify(harness)};
    setTimeout(function () {
      ${blocks}
      setTimeout(function () { __post({ t: 'done', alerts: window.__al }); }, 400);
    }, 30);
  `;
  return '<!doctype html><meta charset="utf-8"><script>' + esc(head) + '<\/script><div id="__h">' + harness + '</div><script>' + esc(code) + '\n<\/script><script>' + esc(run) + '<\/script>';
}

// tests: [{probe, noAlert} | {static: 'regex'}]
// 반환: [{ok, label?}] 테스트 순서대로
export function runPatch(harness, code, tests, timeout = 4000) {
  return new Promise((resolve) => {
    const id = ++seq;
    const results = tests.map((t) => ({ ok: false }));
    const dyn = [];
    tests.forEach((t, i) => {
      if (t.static) results[i] = { ok: !new RegExp(t.static).test(code), static: true };
      else dyn.push({ i, t });
    });
    if (!dyn.length) return resolve(results);
    // 동적 테스트는 R(k) 의 k 가 원래 테스트 번호와 같도록 probe 를 그대로 쓴다
    const probes = [];
    tests.forEach((t) => probes.push(t.static ? '' : t.probe));
    const fr = document.createElement('iframe');
    fr.setAttribute('sandbox', 'allow-scripts');
    fr.style.cssText = 'position:absolute;width:400px;height:300px;left:-9999px;top:0;border:0';
    let fin = false;
    const got = new Set();
    function end(alerts) {
      if (fin) return;
      fin = true;
      window.removeEventListener('message', on);
      try { fr.remove(); } catch (e) {}
      for (const { i, t } of dyn) {
        if (!got.has(i)) results[i] = { ok: false };
        if (t.noAlert && alerts > 0) results[i] = { ok: false, alert: true };
      }
      resolve(results);
    }
    function on(e) {
      const d = e.data;
      if (!d || d.ds !== 1 || d.id !== id) return;
      if (d.t === 'r') { got.add(d.k); if (!tests[d.k].static) results[d.k] = { ok: !!d.ok }; }
      else if (d.t === 'done') end(d.alerts || 0);
    }
    window.addEventListener('message', on);
    fr.srcdoc = buildPatchDoc(id, harness, code, probes);
    document.body.appendChild(fr);
    setTimeout(() => end(0), timeout);
  });
}
