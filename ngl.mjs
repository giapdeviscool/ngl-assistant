import { chromium } from 'playwright';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const defaultURL = 'https://learn.eltngl.com/dashboard/assignments/3381d8f4-aa9e-11f1-b351-0242ac130004/32dfabce-aa9e-11f1-b351-0242ac130004/';

export async function inspectPage(page) {
  await page.screenshot({path: "/tmp/ngl-current.png"});
  const frames = [];
  const controls = new Map();
  for (const [index, frame] of page.frames().entries()) {
    const items = frame.locator('input:not([type=hidden]):not([type=password]),textarea,select,[contenteditable=true],button,[role=radio],[role=radiobutton],[role=checkbox],[role=button]');
    if (index === 2 && (await frame.locator('body').innerText()).startsWith('11a | Grammar Extra | Exercise 1')) {
      const pictures = frame.locator('img');
      for (let n=0;n<await pictures.count();n++) {
        if (await pictures.nth(n).isVisible()) await pictures.nth(n).screenshot({path:'/tmp/ngl-picture-'+n+'.png'});
      }
    }
    const rows = [];
    for (const element of await items.all()) {
      if (!await element.isVisible()) continue;
      const data = await element.evaluate(el => ({
        tag: el.tagName.toLowerCase(),
        context: el.tagName === "BUTTON" && !el.innerText ? el.parentElement.outerHTML : null,
        type: el.getAttribute('type') || el.getAttribute('role') || '',
        editable: el.getAttribute('contenteditable') === 'true',
        label: (el.getAttribute('aria-labelledby') ? document.getElementById(el.getAttribute('aria-labelledby'))?.textContent : '') || el.getAttribute('aria-label') || el.labels?.[0]?.innerText || el.innerText || el.getAttribute('placeholder') || '',
        value: el.value ?? '',
        checked: el.checked ?? el.getAttribute('aria-checked') ?? null,
        selection: { pressed: el.getAttribute('aria-pressed'), selected: el.getAttribute('aria-selected'), className: el.className, style: el.getAttribute('style') },
        options: el.tagName === 'SELECT' ? [...el.options].map(o => ({ value: o.value, text: o.text })) :
          el.getAttribute('role') === 'combobox' ? [...(document.getElementById(el.getAttribute('aria-controls')) || el.parentElement).querySelectorAll('[role=option]')].map(o => ({ value: o.innerText || o.textContent, text: o.innerText || o.textContent })) : [],
      }));
      if (['email', 'tel'].includes(data.type)) continue;
      const id = 'f' + index + '-' + rows.length;
      rows.push({ id, ...data });
      controls.set(id, { element, data, frame });
    }
    frames.push({
      url: frame.url(),
      text: (await frame.locator('body').innerText()).slice(0, 80000),
      controls: rows,
    });
  }
  const signature = createHash('sha256').update(JSON.stringify(frames)).digest('hex');
  return { document: { url: page.url(), signature, frames }, controls };
}

export function validateAnswers(plan, document, controls) {
  if (plan.signature !== document.signature) {
    const sequence = plan.answers?.find(a=>a.action === 'sequence');
    const sameSequence = sequence && plan.sequenceModels && plan.activityTitle && document.frames.some(f=>f.text.startsWith(plan.activityTitle+'\n'))
      && sequence.order.every((id,i)=>controls.get(id)?.data.context?.includes('data-model-id="'+plan.sequenceModels[i]+'"'))
      && plan.answers.every(a=>['sequence','submit'].includes(a.action));
    if (!sameSequence) throw Error('Trang đã thay đổi. Xuất câu hỏi lại trước khi điền.');
  }
  if (!Array.isArray(plan.answers) || plan.answers.length === 0) throw Error('Điền ít nhất một đáp án vào answers.');
  const used = new Set();
  for (const answer of plan.answers) {
    const target = controls.get(answer.id);
    if (!target || used.has(answer.id)) throw Error('Mã ô thiếu hoặc lặp: ' + answer.id);
    used.add(answer.id);
    const { data } = target;
    if (answer.action === 'skip-activity' && data.label === 'Quit activity' && /^(?:(10|11|12)[a-e] \||Unit (10|11|12) Review \|)/.test(answer.nextTitle)) continue;
    if (answer.action === 'retry' && data.tag === 'button' && data.label === 'Clear answers') continue;
    if (answer.action === 'sequence' && data.context?.includes('os-sequence-element') && Array.isArray(answer.order) && answer.order.every(id => controls.get(id)?.data.context?.includes('os-sequence-element'))) continue;
    if (answer.action === 'result-next' && data.tag === 'button' && data.label.trim() === 'Next') continue;
    if (answer.action === 'submit' && data.tag === 'button' && /^Done\s+Submit to Gradebook$/.test(data.label.trim())) continue;
    if (answer.action === 'drop') {
      if (!data.selection.className.includes('draggable__handle') || !Number.isInteger(answer.gap) || answer.gap < 1 || answer.gap > 20) throw Error('Đáp án kéo thả không hợp lệ');
      continue;
    }
    if (answer.action === 'link') {
      const other = controls.get(answer.target);
      if (!data.selection.className.includes('isLinkingMultipleLines__handle') || !other?.data.selection.className.includes('isLinkingMultipleLines__handle')) throw Error('Điểm nối không hợp lệ');
      continue;
    }
    if (answer.action === 'next' && data.tag === 'button' && data.label === 'Go to next screen') continue;
    if (data.type === 'combobox') {
      if (typeof answer.value !== 'string' || !answer.value.trim()) throw Error('Thiếu nội dung dropdown: ' + answer.id);
      continue;
    }
    if (answer.action === 'click') {
      if (data.tag !== 'span' || data.type !== 'button' || answer.text !== data.label) {
        throw Error('Chọn câu yêu cầu đúng span đáp án và text: ' + answer.id);
      }
      continue;
    }
    if (data.tag === 'button' || data.type === 'button' || data.type === 'submit' || data.type === 'reset') {
      throw Error('Nút hành động không phải ô đáp án: ' + answer.id);
    }
    if (data.tag === 'select') {
      if (typeof answer.value !== 'string' || !data.options.some(o => o.value === answer.value)) throw Error('Giá trị select không hợp lệ: ' + answer.id);
    } else if (['checkbox', 'radio', 'radiobutton'].includes(data.type)) {
      if (typeof answer.checked !== 'boolean' || (data.type === 'radio' && !answer.checked)) throw Error('Dùng checked=true/false cho lựa chọn: ' + answer.id);
    } else if ((data.tag === 'input' && ['text', '', 'number', 'search'].includes(data.type)) || data.tag === 'textarea' || data.editable) {
      if (typeof answer.value !== 'string') throw Error('Thiếu value dạng chuỗi: ' + answer.id);
    } else {
      throw Error('Loại ô chưa hỗ trợ: ' + answer.id);
    }
  }
}

export async function fillAnswers(plan, state) {
  validateAnswers(plan, state.document, state.controls);
  for (const answer of plan.answers) {
    const { element, data, frame } = state.controls.get(answer.id);
    if (!await element.isEnabled()) throw Error('Ô đang bị khoá: ' + answer.id);
    if (answer.action === 'sequence') {
      const modelIds = answer.order.map(id => state.controls.get(id).data.context.match(/data-model-id="([^"]+)"/)[1]);
      const visualOrder = () => frame.locator('li.os-sequence-element').filter({visible:true}).evaluateAll(es => es.sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top).map(e=>e.getAttribute('data-model-id')));
      for (let index = 0; index < modelIds.length; index++) {
        const actual = await visualOrder();
        if (actual[index] === modelIds[index]) continue;
        const source = frame.locator('li.os-sequence-element[data-model-id="' + modelIds[index] + '"]').filter({visible:true});
        const target = frame.locator('li.os-sequence-element[data-model-id="' + actual[index] + '"]').filter({visible:true});
        await source.scrollIntoViewIfNeeded();
        let box = await source.boundingBox();
        const mouse = frame.page().mouse;
        await mouse.move(box.x + box.width/2, box.y + box.height/2);
        await mouse.down();
        await mouse.move(box.x + box.width/2, box.y + box.height/2 - 10, {steps:5});
        await target.scrollIntoViewIfNeeded();
        const destination = await target.boundingBox();
        await mouse.move(destination.x + destination.width/2, destination.y + 3, {steps:25});
        await frame.waitForTimeout(150);
        await mouse.up();
        await frame.waitForTimeout(250);
      }
      const actual = await visualOrder();
      if (JSON.stringify(actual) !== JSON.stringify(modelIds)) throw Error('Thứ tự kéo thả chưa khớp: ' + JSON.stringify(actual) + ' expected ' + JSON.stringify(modelIds));
    } else if (answer.action === 'retry') {
      await element.click();
    } else if (answer.action === 'skip-activity') {
      const page = frame.page();
      await element.click();
      const link = page.getByRole('link').filter({hasText: answer.nextTitle}).first();
      await link.waitFor({state: 'visible', timeout: 20000});
      await link.click();
    } else if (answer.action === 'result-next') {
      await frame.getByRole('button', {name: 'Next', exact: true}).click();
    } else if (answer.action === 'submit') {
      const submit = frame.getByRole('button', {name: /^Done\s+Submit to Gradebook$/});
      await submit.click();
      await frame.waitForTimeout(500);
      console.log('Kết quả sau Done: ' + (await frame.locator('body').innerText()).slice(-5000));
    } else if (answer.action === 'drop') {
      const modelId = data.context.match(/data-model-id="([^"]+)"/)[1];
      const source = frame.locator('.om-text-gap__draggable[data-model-id="' + modelId + '"]').filter({visible:true});
      const dest = frame.locator('.om-text-gap__droppable').filter({hasNot: frame.locator('nonexistent')});
      const targets = frame.locator('.om-text-gap__droppable:not(.pool .om-text-gap__droppable)');
      const gap = targets.nth(answer.gap - 1);
      const text = (await source.innerText()).trim();
      await source.dragTo(gap);
      if (!(await gap.innerText()).includes(text)) throw Error('Chưa thả được đáp án vào ô ' + answer.gap);
    } else if (answer.action === 'link') {
      const other = state.controls.get(answer.target).element;
      const before = await frame.locator('body').innerHTML();
      await element.click();
      await other.click();
      if (await frame.locator('body').innerHTML() === before) throw Error('Chưa thấy thay đổi đường nối');
    } else if (answer.action === 'next') {
      const before = await frame.locator('body').innerText();
      await element.click();
      if (await frame.locator('body').innerText() === before) await frame.waitForTimeout(300);
      if (await frame.locator('body').innerText() === before) throw Error('Chưa chuyển màn tiếp theo.');
    } else if (data.type === 'combobox') {
      if ((await element.innerText()).trim() === answer.value.trim()) continue;
      if (await element.getAttribute('aria-expanded') !== 'true') await element.click();
      const choice = frame.getByText(answer.value, { exact: true }).and(frame.locator('[role=option]')).filter({ visible: true });
      await choice.first().waitFor({ state: 'visible', timeout: 5000 });
      if (await choice.count() !== 1 || (await choice.innerText()).trim() !== answer.value.trim()) {
        throw Error('Không tìm thấy lựa chọn duy nhất: ' + answer.value);
      }
      await choice.click();
      if ((await element.innerText()).trim() !== answer.value.trim()) throw Error('Chưa xác minh dropdown: ' + answer.id);
    } else if (answer.action === 'click') {
      const before = await element.evaluate(el => el.parentElement.outerHTML);
      await element.click();
      await frame.waitForTimeout(150);
      const after = await element.evaluate(el => el.parentElement.outerHTML);
      if (before === after) throw Error('Chưa xác nhận thay đổi trạng thái câu: ' + answer.id);
    } else if (data.tag === 'select') {
      await element.selectOption(answer.value);
      if (await element.inputValue() !== answer.value) throw Error('Chưa chọn được: ' + answer.id);
    } else if (['checkbox', 'radio', 'radiobutton'].includes(data.type)) {
      if (data.type === 'radiobutton') {
        if (await element.getAttribute('aria-checked') !== String(answer.checked)) await element.click();
      } else {
        await element.setChecked(answer.checked);
      }
      const checked = await element.evaluate(el => el.checked ?? (el.getAttribute('aria-checked') === 'true'));
      if (checked !== answer.checked) throw Error('Chưa chọn được: ' + answer.id);
    } else {
      await element.fill(answer.value);
      const value = data.editable ? await element.innerText() : await element.inputValue();
      if (value !== answer.value) throw Error('Chưa điền được: ' + answer.id);
    }
  }
}

async function main() {
  const url = process.argv.slice(2).find(arg => !arg.startsWith('--')) || defaultURL;
  if (new URL(url).origin !== 'https://learn.eltngl.com') throw Error('Dùng link bài tập trên https://learn.eltngl.com.');
  const session = resolve(root, 'session');
  await mkdir(session, { recursive: true, mode: 0o700 });
  const context = await chromium.launchPersistentContext(resolve(root, '.profile'), { channel: 'chrome', headless: false });
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const page = await context.newPage();
    let queue = [];
    let position = -1;
    async function openActivity(index) {
      if (index >= queue.length) { console.log('Đã đến hết Unit 12.'); return; }
      const item = queue[index];
      if (/\b(listening|dictation|pronunciation)\b/i.test(item.title)) {
        console.log('Bỏ qua bài nghe/phát âm: ' + item.title);
        position = index;
        return openActivity(index + 1);
      }
      await page.goto(url);
      const link = page.getByRole('link').filter({ hasText: item.title });
      await link.first().waitFor({ state: 'visible', timeout: 20000 });
      await link.first().click();
      position = index;
      console.log('Đã mở ' + (index + 1) + '/' + queue.length + ': ' + item.title);
      let state;
      const deadline = Date.now() + 20000;
      do {
        state = await inspectPage(page);
        if (state.document.frames.some(frame => frame.text.includes(item.title))) break;
        await page.waitForTimeout(300);
      } while (Date.now() < deadline);
      const activity = state.document.frames.find(frame => frame.text.includes(item.title) && !frame.text.includes('Hoạt động bài tập'));
      if (!activity) throw Error('Bài chưa tải xong. Nhập read để kiểm tra trước khi chuyển tiếp.');
      const editable = activity.controls.some(c => c.tag === 'input' || c.tag === 'textarea' || c.tag === 'select' || c.editable || ['radio', 'checkbox'].includes(c.type));
      const graded = /Submit to Gradebook|Check answers|Nộp|Chấm điểm/i.test(activity.text);
      if (!editable && !graded && /\b(review|summary)\b/i.test(item.title)) {
        console.log('Bỏ qua trang ôn tập không có ô đáp án/chấm điểm.');
        return openActivity(index + 1);
      }
      await writeFile(resolve(session, 'questions.json'), JSON.stringify(state.document, null, 2), { mode: 0o600 });
      await writeFile(resolve(session, 'answers.json'), JSON.stringify({ signature: state.document.signature, answers: [] }, null, 2), { mode: 0o600 });
      console.log('Đã xuất câu hỏi của bài hiện tại vào session/questions.json.');
    }
    let resumeTitle;
    if (process.argv.includes('--resume')) {
      const saved = JSON.parse(await readFile(resolve(session, 'questions.json'), 'utf8'));
      const activity = saved.frames.find(frame => /^8[a-e] \||^(9|10|11|12)[a-e] \|/.test(frame.text));
      if (activity) resumeTitle = activity.text.split('\n')[0];
    }
    await page.goto(url);
    if (resumeTitle) {
      try {
        await page.getByRole('link').filter({ hasText: resumeTitle }).first().click({ timeout: 20000 });
      } catch {
        console.log('Chưa mở lại được bài. Giữ Chrome mở để tiếp tục đăng nhập hoặc chọn bài.');
      }
    }
    console.log('Lệnh: units (mở Unit 8–12) | next | read | fill | quit');
    for (;;) {
      const command = (await rl.question('NGL> ')).trim();
      if (command === 'quit') break;
      try {
        // Reload helpers while keeping the same browser, tab and login session.
        const helpers = await import(new URL('./ngl.mjs?revision=' + Date.now(), import.meta.url));
        if (command === 'units') {
          await page.goto(url);
          await page.getByRole('link').filter({ hasText: '8a | Vocabulary | Exercise 1' }).first().waitFor({ timeout: 20000 });
          queue = await page.getByRole('link').evaluateAll(links => links.map(link => {
            const text = (link.innerText || '').replace(/\s+/g, ' ').trim();
            const title = text.split(/Điểm|Lần thực hiện|Score|Attempts/)[0].replace(/^Status:\s*Done\s*/, '').trim();
            return { title };
          }).filter(item => /^(?:(?:8|9|10|11|12)[a-e]\s*\||Unit\s+(?:8|9|10|11|12)\s+Review\s*\|)/i.test(item.title)));
          queue = [...new Map(queue.map(item => [item.title, item])).values()];
          if (!queue.length) throw Error('Chưa tìm thấy bài Unit 8–12 trong mục Bài tập.');
          await writeFile(resolve(session, 'queue.json'), JSON.stringify(queue, null, 2), { mode: 0o600 });
          await openActivity(0);
        } else if (command === 'next') {
          if (!queue.length) throw Error('Nhập units để lấy danh sách bài trước.');
          await openActivity(position + 1);
        } else if (command === 'read') {
          const state = await helpers.inspectPage(page);
          await writeFile(resolve(session, 'questions.json'), JSON.stringify(state.document, null, 2), { mode: 0o600 });
          await writeFile(resolve(session, 'answers.json'), JSON.stringify({ signature: state.document.signature, answers: [] }, null, 2), { mode: 0o600 });
          console.log('Đã ghi session/questions.json và tạo session/answers.json. Điền đáp án, lưu rồi nhập fill.');
        } else if (command === 'fill') {
          const plan = JSON.parse(await readFile(resolve(session, 'answers.json'), 'utf8'));
          const state = await helpers.inspectPage(page);
          await helpers.fillAnswers(plan, state);
          console.log('Đã xác minh điền ' + plan.answers.length + ' ô. Kiểm tra và nộp trên Chrome khi sẵn sàng.');
        } else {
          console.log('units mở bài đầu Unit 8–12; next mở bài tiếp; read xuất câu hỏi; fill điền đáp án; quit thoát.');
        }
      } catch (error) {
        console.error(error.message);
        console.error('Nếu đã điền một phần, kiểm tra trang rồi nhập read để lấy trạng thái mới.');
      }
    }
  } finally {
    rl.close();
    await context.close();
  }
}

if (!new URL(import.meta.url).search && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
