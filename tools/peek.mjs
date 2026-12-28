import fs from 'node:fs';
function chunks(buf) {
  const out = {};
  let o = 8;
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString('ascii', o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    if (type === 'tEXt') {
      const i = data.indexOf(0);
      out[data.toString('latin1', 0, i)] = data.toString('latin1', i + 1);
    } else if (type === 'iTXt') {
      const i = data.indexOf(0);
      const k = data.toString('latin1', 0, i);
      const cf = data[i + 1];
      const j = data.indexOf(0, i + 3);
      const j2 = data.indexOf(0, j + 1);
      out[k] = { cf, text: data.toString('utf8', j2 + 1) };
    }
    o += 12 + len;
    if (type === 'IEND') break;
  }
  return out;
}
const files = process.argv.slice(2);
for (const f of files) {
  const c = chunks(fs.readFileSync(f));
  console.log('==', f.split('/').pop(), Object.keys(c));
  for (const k of ['ccv3', 'chara']) {
    if (!c[k]) continue;
    const v = typeof c[k] === 'string' ? c[k] : c[k].text;
    let j;
    try { j = JSON.parse(Buffer.from(v, 'base64').toString('utf8')); } catch (e) { console.log(k, 'decode fail', e.message); continue; }
    const d = j.data || j;
    const book = j.data?.character_book || d.character_book;
    console.log(' ', k, 'spec=', j.spec, 'name=', d.name, 'desc=', (d.description || '').length, 'first=', (d.first_mes || '').length, 'alt=', (d.alternate_greetings || []).length, 'book=', book?.entries?.length, 'ext=', Object.keys(j.data?.extensions || {}));
    if (book?.entries?.length) console.log('   entry0', JSON.stringify(book.entries[0]).slice(0, 400));
    console.log('   fields', Object.keys(d).join(','));
    console.log('   first_mes', JSON.stringify((d.first_mes || '').slice(0, 200)));
  }
}
