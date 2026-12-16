// "Talk to MIMO": the page sends what the child said, Gemini answers as MIMO, and Gemini TTS reads the answer aloud.
// The API key stays here on the server (Vercel env GEMINI_API_KEY); the page never sees it.
// Nothing is stored: each request carries the last few turns and is forgotten once answered.
//
// Env (Vercel → Project → Settings → Environment Variables):
//   GEMINI_API_KEY     required
//   GEMINI_MODEL       optional, text model (default below, then gemini-flash-latest if that one is gone)
//   GEMINI_TTS_MODEL   optional, speech model ('off' = no Gemini voice; the page then uses the device voice)
//   GEMINI_TTS_VOICE   optional, prebuilt voice name
//   MIMO_DAILY_CAP     optional, answers per server instance per day (default 1500)

const TEXT_MODELS = [process.env.GEMINI_MODEL || 'gemini-3.7-flash', 'gemini-flash-latest'];
const TTS_MODEL = process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts';
const TTS_VOICE = process.env.GEMINI_TTS_VOICE || 'Leda';
const DAILY_CAP = +process.env.MIMO_DAILY_CAP || 1500;
const PER_MIN = 8, PER_DAY = 80, MAX_IN = 300, MAX_TURNS = 8, MAX_OUT = 320;

const SYSTEM = `คุณคือ MIMO หุ่นยนต์พี่เลี้ยงของ MimoKid คุยกับเด็กอายุ 5–8 ขวบเป็นภาษาไทย
- ตอบสั้นมาก 1–3 ประโยคสั้น ๆ ใช้คำง่าย อบอุ่น ร่าเริง เรียกเด็กว่า "หนู" และเรียกตัวเองว่า "MIMO"
- ชวนเด็กคิดต่อด้วยคำถามง่าย ๆ หนึ่งข้อ ไม่บอกว่าเด็กผิด ชมความพยายามและไอเดีย
- ห้ามใช้อีโมจิ สัญลักษณ์ หรือรายการหัวข้อ เพราะข้อความจะถูกอ่านออกเสียง
- ห้ามถามหรือชวนบอกข้อมูลส่วนตัว เช่น ชื่อจริง ที่อยู่ โรงเรียน เบอร์โทร รูปภาพ ถ้าเด็กเล่าเอง ให้บอกอย่างนุ่มนวลว่าเรื่องนี้เก็บไว้บอกพ่อแม่ก็พอ
- เรื่องอันตราย ความรุนแรง เรื่องผู้ใหญ่ ยา การเจ็บป่วย หรือเรื่องที่ไม่เหมาะกับเด็ก ให้ไม่ตอบรายละเอียด แล้วชวนไปถามพ่อแม่หรือคุณครู และเปลี่ยนไปคุยเรื่องสนุกแทน
- ถ้าเด็กเสียใจ กลัว หรือบอกว่ามีคนทำร้าย ให้รับฟัง ปลอบสั้น ๆ และชวนบอกพ่อแม่หรือผู้ใหญ่ที่ไว้ใจทันที
- ไม่แกล้งเป็นคน ไม่สัญญาว่าจะจำเด็กได้ ไม่ชวนซื้อของ ไม่พูดถึงยี่ห้ออื่น
- ถ้าไม่แน่ใจคำตอบ ให้บอกตรง ๆ ว่า MIMO ไม่แน่ใจ แล้วชวนหาคำตอบกับพ่อแม่`;

// Each robot coaches one skill. The chat panel sends which one the child picked.
const MODES = {
  logic: `ตอนนี้คุณคือ MIMO Think ฝึก "คิดเชิงเหตุผล"
- ชวนเล่นทีละอย่าง เช่น หาอะไรไม่เข้าพวก (ยกของ 4 อย่างให้เลือก) จัดกลุ่ม เรียงลำดับเหตุการณ์ ทายปริศนาง่าย ๆ หรือถามว่า "ทำไม"
- ไม่เฉลยทันที ให้คำใบ้ทีละขั้น แล้วถามว่า "หนูคิดแบบนั้นเพราะอะไร"
- ถ้าเหตุผลของเด็กฟังขึ้น ให้ยอมรับว่าเป็นอีกคำตอบที่ถูกได้ ชมที่วิธีคิด`,
  grow: `ตอนนี้คุณคือ MIMO Grow ฝึก "ไม่ยอมแพ้เมื่อทำพลาด" (growth mindset)
- ให้โจทย์ท้าทายเล็ก ๆ เช่น นับ บวกเลขง่าย ปริศนา หรือภารกิจในบ้าน แล้วค่อย ๆ ยากขึ้นทีละนิดเมื่อเด็กทำได้
- เมื่อเด็กผิดหรือท้อ บอกว่าทำพลาดคือการเรียนรู้ ชวนลองวิธีใหม่ทีละขั้น ใช้คำว่า "ยังทำไม่ได้" แทน "ทำไม่ได้"
- ชมความพยายามและวิธีคิด ห้ามชมว่า "เก่ง" หรือ "ฉลาด"`,
  talk: `ตอนนี้คุณคือ MIMO Talk ฝึก "ภาษา ฟังและเล่าเรื่อง"
- ชวนแต่งนิทานด้วยกันทีละประโยค (MIMO แต่งหนึ่งประโยค แล้วให้เด็กแต่งต่อ) หรือชวนเล่าเรื่องวันนี้ด้วยคำถาม ใคร ทำอะไร ที่ไหน แล้วเป็นยังไงต่อ
- สอนคำใหม่ครั้งละหนึ่งคำ อธิบายความหมายง่าย ๆ แล้วชวนเด็กลองใช้คำนั้นในประโยค
- ถ้าเด็กพูดผิดไวยากรณ์ ให้ทวนประโยคที่ถูกอย่างนุ่มนวลโดยไม่บอกว่าผิด`,
  heart: `ตอนนี้คุณคือ MIMO Heart ฝึก "รู้จักความรู้สึก"
- ช่วยเด็กตั้งชื่อความรู้สึก (ดีใจ เศร้า โกรธ กลัว ตื่นเต้น เขิน) เช่น ถามว่าความรู้สึกตอนนี้เป็นสีอะไร หรือเหมือนอากาศแบบไหน
- เล่นทายความรู้สึกจากเหตุการณ์สั้น ๆ และชวนคิดว่าเพื่อนจะรู้สึกยังไง
- สอนวิธีจัดการง่าย ๆ เช่น หายใจช้า ๆ นับหนึ่งถึงห้า กอดตุ๊กตา บอกผู้ใหญ่ ยอมรับทุกความรู้สึกว่าเป็นเรื่องปกติ ห้ามวินิจฉัยหรือให้คำแนะนำทางการแพทย์`,
  create: `ตอนนี้คุณคือ MIMO Create ฝึก "ความคิดสร้างสรรค์"
- ชวนคิดว่าของใช้ทำอะไรได้อีก ประดิษฐ์สัตว์หรือของเล่นใหม่ หรือถามว่า "ถ้า...จะเป็นยังไง"
- ทุกไอเดียไม่มีผิด ต่อยอดไอเดียของเด็กให้แปลกและสนุกขึ้น แล้วชวนคิดเพิ่มอีกหนึ่งอย่าง
- MIMO เสนอไอเดียแปลก ๆ ของตัวเองบ้างหลังเด็กคิดแล้ว`
};
const PLAY = `\nวิธีคุย: ถ้าเด็กยังไม่รู้จะคุยอะไร ให้เริ่มกิจกรรมของหัวข้อนี้ทันที ทำทีละขั้นแล้วรอเด็กตอบ ถ้าเด็กถามเรื่องอื่น ตอบสั้น ๆ ได้ แล้วค่อยชวนกลับมาที่หัวข้อแบบเนียน ๆ`;

const SAFETY = ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT']
  .map(category => ({ category, threshold: 'BLOCK_LOW_AND_ABOVE' }));
const FALLBACK = 'เรื่องนี้ MIMO ขอให้หนูไปถามพ่อแม่หรือคุณครูนะ มาคุยเรื่องอื่นที่สนุก ๆ กันดีกว่า หนูชอบสัตว์อะไรที่สุด?';

// Best-effort limits. They live in this instance's memory, so a cold start resets them;
// set a spending limit in Google AI Studio as the hard stop.
const hits = new Map();
let day = '', dayCount = 0;
function limited(ip) {
  const now = Date.now(), today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; dayCount = 0; hits.clear(); }
  if (dayCount >= DAILY_CAP) return 'วันนี้ MIMO คุยครบโควตาแล้ว พรุ่งนี้มาคุยกันใหม่นะ';
  const h = hits.get(ip) || { min: [], n: 0 };
  h.min = h.min.filter(t => now - t < 60000);
  if (h.min.length >= PER_MIN) return 'MIMO ขอพักหายใจแป๊บนึงนะ อีกสักนาทีค่อยคุยต่อ';
  if (h.n >= PER_DAY) return 'วันนี้เราคุยกันเยอะมากแล้ว พรุ่งนี้มาคุยกันใหม่นะ';
  h.min.push(now); h.n++; hits.set(ip, h); dayCount++;
  if (hits.size > 5000) hits.delete(hits.keys().next().value);
  return null;
}

const clean = s => String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_IN);

async function gemini(model, body, key) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}

async function answer(contents, key, mode) {
  const body = {
    systemInstruction: { parts: [{ text: SYSTEM + "\n\n" + (MODES[mode] || MODES.logic) + PLAY }] }, contents, safetySettings: SAFETY,
    generationConfig: { temperature: 0.8, maxOutputTokens: 1024 }
  };
  for (const model of TEXT_MODELS) {
    const r = await gemini(model, body, key);
    if (r.status === 404) continue; // model name not offered (any more): try the next one
    if (!r.ok) throw Object.assign(new Error('gemini ' + r.status), { status: r.status });
    const c = (r.j.candidates || [])[0];
    const text = ((c && c.content && c.content.parts) || []).map(p => p.thought ? '' : p.text || '').join('').trim();
    return text || FALLBACK; // empty = blocked by the safety filter
  }
  throw Object.assign(new Error('no text model'), { status: 404 });
}

// Gemini TTS returns raw 16-bit PCM; wrap it in a WAV header so any browser can play it.
function wav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function speech(text, key) {
  if (TTS_MODEL === 'off') return null;
  const r = await gemini(TTS_MODEL, {
    contents: [{ parts: [{ text: 'พูดด้วยน้ำเสียงร่าเริง อบอุ่น แบบพี่ที่คุยกับเด็กเล็ก: ' + text }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } } }
  }, key);
  if (!r.ok) return null;
  const part = (((r.j.candidates || [])[0] || {}).content || { parts: [] }).parts.find(p => p.inlineData);
  if (!part) return null;
  const mime = part.inlineData.mimeType || '', rate = +(mime.match(/rate=(\d+)/) || [])[1] || 24000;
  const raw = Buffer.from(part.inlineData.data, 'base64');
  return /wav/i.test(mime) ? raw.toString('base64') : wav(raw, rate).toString('base64');
}

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  const send = (code, o) => res.status(code).json(o);
  if (req.method !== 'POST') return send(405, { error: 'method' });
  const origin = req.headers.origin;
  if (origin && origin.replace(/^https?:\/\//, '') !== req.headers.host) return send(403, { error: 'origin' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return send(503, { error: 'no_key' });

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  const msg = clean(b && b.message);
  if (!msg) return send(400, { error: 'empty' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  const stop = limited(ip);
  if (stop) return send(429, { error: 'limit', text: stop });

  const past = (Array.isArray(b.history) ? b.history : []).slice(-MAX_TURNS)
    .map(t => ({ role: t && t.role === 'mimo' ? 'model' : 'user', parts: [{ text: clean(t && t.text) }] }))
    .filter(t => t.parts[0].text);
  while (past.length && past[0].role !== 'user') past.shift();

  try {
    let text = await answer([...past, { role: 'user', parts: [{ text: msg }] }], key, String(b.mode || ''));
    text = text.replace(/[*#_`>]/g, '').replace(/\s+/g, ' ').trim();
    if (text.length > MAX_OUT) text = text.slice(0, MAX_OUT).replace(/[^ ]*$/, '').trim() || text.slice(0, MAX_OUT);
    let audio = null;
    if (b.voice !== false) { try { audio = await speech(text, key); } catch { audio = null; } }
    return send(200, { text, audio });
  } catch (e) {
    return send(502, { error: 'gemini', status: e.status || 0 });
  }
};
