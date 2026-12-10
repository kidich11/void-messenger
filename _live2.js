// Живая проверка BUG-FIX-004 между двумя вкладками (Edge headless + CDP).
const CDP = 'http://127.0.0.1:9223';
const PAGE = 'http://localhost:3000/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newTarget() {
  const url = CDP + '/json/new?' + encodeURIComponent(PAGE);
  let r = await fetch(url, { method: 'PUT' });
  if (!r.ok) r = await fetch(url);
  if (!r.ok) throw new Error('не удалось создать вкладку: ' + r.status);
  return r.json();
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let id = 0;
    ws.onopen = () =>
      resolve({
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const msgId = ++id;
            pending.set(msgId, { res, rej });
            ws.send(JSON.stringify({ id: msgId, method, params }));
          });
        },
        close: () => ws.close(),
      });
    ws.onerror = reject;
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (!msg.id || !pending.has(msg.id)) return;
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
    };
  });
}

async function openTab(name, flagCode) {
  const target = await newTarget();
  const cdp = await connect(target.webSocketDebuggerUrl);
  const evalJs = async (expr) => {
    const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' :: ' + expr);
    return r.result.value;
  };
  await cdp.send('Runtime.enable');
  for (let i = 0; i < 40; i++) {
    if (await evalJs('document.readyState === "complete"')) break;
    await sleep(250);
  }
  await sleep(400);
  await evalJs(`
    (() => {
      document.querySelector('#namer-input').value = ${JSON.stringify(name)};
      document.querySelector('.namer__flag[data-code=${flagCode}]').click();
      document.querySelector('#namer-submit').click();
      return true;
    })()
  `);
  await sleep(600);
  return { target, cdp, evalJs };
}

async function main() {
  const results = [];
  const check = (n, ok, extra = '') => results.push((ok ? 'PASS' : 'FAIL') + ' — ' + n + (extra ? ' | ' + extra : ''));

  const a = await openTab('Тестер', 'RU');
  const b = await openTab('Второй', 'BY');
  await sleep(600);

  check('вкладка A вошла', await a.evalJs('document.querySelector("#namer").hidden'));
  check('вкладка B вошла', await b.evalJs('document.querySelector("#namer").hidden'));
  check(
    'B видит пользователя Тестер в списке',
    await b.evalJs('document.querySelector("#users-list").textContent.includes("Тестер")')
  );

  // A печатает -> B должен увидеть индикатор
  await a.evalJs(`
    (() => {
      const inp = document.querySelector('#message-input');
      inp.value = 'печатаю текст';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()
  `);
  await sleep(800);
  const bTypingVisible = await b.evalJs('!document.querySelector("#typing").hidden');
  const bTypingText = await b.evalJs('document.querySelector("#typing-text").textContent');
  check('B видит «Тестер печатает»', bTypingVisible && bTypingText.includes('Тестер'), bTypingText);

  // A жмёт Enter -> B получает сообщение и индикатор гаснет
  await a.evalJs(`
    (() => {
      const inp = document.querySelector('#message-input');
      inp.value = 'Сообщение по Enter';
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      return true;
    })()
  `);
  await sleep(1000);
  check(
    'B получил сообщение по Enter',
    await b.evalJs('document.querySelector("#messages").textContent.includes("Сообщение по Enter")')
  );
  check('B видит автора с флагом', await b.evalJs('!!document.querySelector("#messages .msg__author .flag")'));
  check('у A поле очищено', await a.evalJs('document.querySelector("#message-input").value === ""'));
  await sleep(500);
  check('у B индикатор «печатает» погас', await b.evalJs('document.querySelector("#typing").hidden'));

  // Shift+Enter у A не отправляет и не долетает до B
  await a.evalJs(`
    (() => {
      const inp = document.querySelector('#message-input');
      inp.value = 'не должно уйти';
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
      return true;
    })()
  `);
  await sleep(800);
  check(
    'Shift+Enter не долетел до B',
    !(await b.evalJs('document.querySelector("#messages").textContent.includes("не должно уйти")'))
  );

  console.log(results.join('\n'));
  console.log(results.some((r) => r.startsWith('FAIL')) ? '\nИТОГ: есть ошибки' : '\nИТОГ: все проверки пройдены');

  for (const t of [a, b]) {
    await fetch(CDP + '/json/close/' + t.target.id).catch(() => {});
    t.cdp.close();
  }
}

main().catch((e) => {
  console.error('ОШИБКА ПРОВЕРКИ:', e.message);
  process.exit(1);
});
