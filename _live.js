// Временная живая проверка BUG-FIX-004 в реальном браузере (Edge headless через CDP).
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

async function main() {
  const target = await newTarget();
  const cdp = await connect(target.webSocketDebuggerUrl);
  const results = [];
  const check = (name, ok, extra = '') =>
    results.push((ok ? 'PASS' : 'FAIL') + ' — ' + name + (extra ? ' | ' + extra : ''));

  const evalJs = async (expr) => {
    const r = await cdp.send('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' :: ' + expr);
    return r.result.value;
  };

  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');

  // ждём полной загрузки страницы
  for (let i = 0; i < 40; i++) {
    if (await evalJs('document.readyState === "complete"')) break;
    await sleep(250);
  }
  await sleep(500);

  check('страница загрузилась', await evalJs('document.readyState === "complete"'));
  check('окно ввода имени открыто', await evalJs('!document.querySelector("#namer").hidden'));

  // входим под именем и выбираем флаг
  await evalJs(`
    (() => {
      document.querySelector('#namer-input').value = 'Тестер';
      document.querySelector('.namer__flag[data-code=RU]').click();
      document.querySelector('#namer-submit').click();
      return true;
    })()
  `);
  await sleep(600);

  check('после входа окно имени скрыто', await evalJs('document.querySelector("#namer").hidden'));
  check(
    'имя и флаг отрисованы в шапке',
    await evalJs('document.querySelector("#my-name").textContent.includes("Тестер")'),
    await evalJs('document.querySelector("#my-name").textContent.trim()')
  );
  check('поле ввода — textarea', await evalJs('document.querySelector("#message-input").tagName === "TEXTAREA"'));

  const countMsgs = () => evalJs('document.querySelectorAll("#messages .msg").length');

  // --- Enter отправляет ---
  const before = await countMsgs();
  await evalJs(`
    (() => {
      const inp = document.querySelector('#message-input');
      inp.focus();
      inp.value = 'Проверка Enter';
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      return true;
    })()
  `);
  await sleep(900);
  const afterEnter = await countMsgs();
  check('Enter добавил сообщение в ленту', afterEnter === before + 1, `было ${before}, стало ${afterEnter}`);
  check(
    'текст сообщения есть в ленте',
    await evalJs('document.querySelector("#messages").textContent.includes("Проверка Enter")')
  );
  check('поле очищено после Enter', await evalJs('document.querySelector("#message-input").value === ""'));
  check(
    'фокус вернулся в поле',
    await evalJs('document.activeElement === document.querySelector("#message-input")')
  );

  // --- Shift+Enter не отправляет ---
  const beforeShift = await countMsgs();
  await evalJs(`
    (() => {
      const inp = document.querySelector('#message-input');
      inp.value = 'строка1';
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
      return true;
    })()
  `);
  await sleep(600);
  check('Shift+Enter не отправил сообщение', (await countMsgs()) === beforeShift);
  check('текст остался в поле', await evalJs('document.querySelector("#message-input").value === "строка1"'));

  // --- пустое сообщение ---
  const beforeEmpty = await countMsgs();
  await evalJs(`
    (() => {
      const inp = document.querySelector('#message-input');
      inp.value = '   ';
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      return true;
    })()
  `);
  await sleep(500);
  check('пробелы не отправились', (await countMsgs()) === beforeEmpty);

  // --- кнопка отправки ---
  await evalJs(`
    (() => {
      document.querySelector('#message-input').value = 'Через кнопку';
      document.querySelector('#send-btn').click();
      return true;
    })()
  `);
  await sleep(800);
  check(
    'кнопка отправки работает',
    await evalJs('document.querySelector("#messages").textContent.includes("Через кнопку")')
  );

  // --- индикатор «печатает» гаснет ---
  await evalJs(`
    (() => {
      const inp = document.querySelector('#message-input');
      inp.value = 'печатаю';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()
  `);
  await sleep(400);
  const typingOn = await evalJs('!document.querySelector("#typing").hidden');
  await evalJs(`
    (() => {
      document.querySelector('#message-input').value = 'отправка';
      document.querySelector('#send-btn').click();
      return true;
    })()
  `);
  await sleep(500);
  const typingOff = await evalJs('document.querySelector("#typing").hidden');
  check('индикатор «печатает» включался при вводе', typingOn);
  check('индикатор «печатает» погас после отправки', typingOff);

  // --- ошибки в консоли ---
  const errors = await evalJs('window.__errors ? window.__errors.length : 0');

  console.log(results.join('\n'));
  console.log(results.some((r) => r.startsWith('FAIL')) ? '\nИТОГ: есть ошибки' : '\nИТОГ: все проверки пройдены');

  await fetch(CDP + '/json/close/' + target.id).catch(() => {});
  cdp.close();
}

main().catch((e) => {
  console.error('ОШИБКА ПРОВЕРКИ:', e.message);
  process.exit(1);
});
