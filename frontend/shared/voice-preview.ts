const greetings: Record<string, string> = {
  vi: 'Xin chào, chúc bạn một ngày thật nhiều niềm vui.', en: 'Hello, welcome to the library. Have a lovely day.',
  ja: 'こんにちは。図書館へようこそ。', ko: '안녕하세요. 도서관에 오신 것을 환영합니다.',
  fr: 'Bonjour, bienvenue à la bibliothèque.', de: 'Hallo, willkommen in der Bibliothek.',
  zh: '你好，欢迎来到图书馆。', cmn: '你好，欢迎来到图书馆。', yue: '你好，歡迎嚟到圖書館。',
  es: 'Hola, bienvenidos a la biblioteca.', pt: 'Olá, bem-vindo à biblioteca.', it: 'Ciao, benvenuti in biblioteca.',
  ru: 'Здравствуйте, добро пожаловать в библиотеку.', th: 'สวัสดี ยินดีต้อนรับสู่ห้องสมุด',
  ar: 'مرحباً بكم في المكتبة.', id: 'Halo, selamat datang di perpustakaan.', hi: 'नमस्ते, पुस्तकालय में आपका स्वागत है।',
  nl: 'Hallo, welkom in de bibliotheek.', tr: 'Merhaba, hoş geldiniz.', ms: 'Selamat datang ke perpustakaan.',
  af: 'Hallo, welkom hier.', am: 'ሰላም፣ እንኳን ደህና መጡ።', az: 'Salam, xoş gəlmisiniz.', be: 'Вітаю, калі ласка, заходзьце.',
  bg: 'Здравейте, добре дошли.', bn: 'নমস্কার, আপনাকে স্বাগতম।', bs: 'Dobar dan, dobro došli.', cs: 'Dobrý den, vítejte.',
  da: 'Hej, og velkommen.', el: 'Γεια σας, καλώς ήρθατε.', fa: 'سلام، خوش آمدید.', fi: 'Hei ja tervetuloa.',
  fil: 'Kumusta, maligayang pagdating.', gu: 'નમસ્તે, આપનું સ્વાગત છે.', ha: 'Sannu, barka da zuwa.', he: 'שלום, ברוכים הבאים.',
  hr: 'Dobar dan, dobro došli.', hu: 'Jó napot, üdvözlöm.', hy: 'Բարև ձեզ, բարի գալուստ։', is: 'Halló, velkomin.',
  ka: 'გამარჯობა, კეთილი იყოს თქვენი მობრძანება.', kk: 'Сәлеметсіз бе, қош келдіңіз.', km: 'សួស្តី សូមស្វាគមន៍។',
  kn: 'ನಮಸ್ಕಾರ, ಸ್ವಾಗತ.', ky: 'Саламатсызбы, кош келиңиз.', lo: 'ສະບາຍດີ ຍິນດີຕ້ອນຮັບ.',
  ml: 'നമസ്കാരം, സ്വാഗതം.', mn: 'Сайн байна уу, тавтай морил.', mr: 'नमस्कार, आपले स्वागत आहे.', my: 'မင်္ဂလာပါ၊ ကြိုဆိုပါတယ်။',
  nb: 'Hei, og velkommen.', ne: 'नमस्ते, स्वागत छ।', pa: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਜੀ ਆਇਆਂ ਨੂੰ।', pl: 'Dzień dobry, witamy.',
  ro: 'Bună ziua, bine ați venit.', si: 'ආයුබෝවන්, සාදරයෙන් පිළිගනිමු.', sk: 'Dobrý deň, vitajte.',
  sl: 'Dober dan, dobrodošli.', sr: 'Добар дан, добро дошли.', sv: 'Hej och välkommen.', sw: 'Habari, karibu sana.',
  ta: 'வணக்கம், வரவேற்கிறோம்.', te: 'నమస్కారం, స్వాగతం.', uz: 'Salom, xush kelibsiz.',
};

type Choice = { provider?: string; lang: string; voice: string };
type Job = { status: string; jobId: string; audioUrl: string | null };
type PreviewApi<J> = {
  synthesize(input: Choice & { text: string; speed: number; translateTo: null }, context: string): Promise<J>;
  job(id: string): Promise<J>;
};

export const previewNotice = 'Tạo một bản thu ngắn bằng giọng này? Bản thu được lưu vào lịch sử và tính vào hạn mức.';

export async function voicePreview<J extends Job>(api: PreviewApi<J>, choice: Choice, signal: AbortSignal) {
  const text = greetings[choice.lang.split('-')[0]] ?? '1, 2, 3. 4, 5, 6.';
  const input = { ...choice, text, speed: 1, translateTo: null };
  if (signal.aborted) return;
  let job = await api.synthesize(input, 'voice-preview');
  const deadline = Date.now() + 90000;
  while (!signal.aborted && (job.status === 'PENDING' || job.status === 'PROCESSING')) {
    if (Date.now() >= deadline) throw new Error('Chưa có âm thanh. Kiểm tra lại trong Bản thu.');
    await new Promise(resolve => setTimeout(resolve, 1200));
    if (signal.aborted) return;
    job = await api.job(job.jobId);
  }
  if (signal.aborted) return;
  if (job.status !== 'DONE' || !job.audioUrl) throw new Error('Không tạo được bản nghe thử.');
  return { ...job, ...input, charCount: text.length, createdAt: new Date().toISOString() };
}
