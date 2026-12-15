import { all } from '../db.js';
import { rateLimit, route, text } from '../lib.js';

async function clubFacts() {
  const pitches = await all('SELECT name, kind, price_per_hour_cents, open_hour, close_hour FROM pitches WHERE active = 1 ORDER BY name');
  const products = await all('SELECT name, price_cents FROM products WHERE active = 1 ORDER BY price_cents LIMIT 6');
  const teams = await all('SELECT name, city FROM teams ORDER BY name LIMIT 6');
  return {
    pitches: pitches.map((p) => `${p.name} (${p.kind}, ${(p.price_per_hour_cents / 100).toFixed(2)}/hour, ${String(p.open_hour).padStart(2, '0')}:00-${String(p.close_hour).padStart(2, '0')}:00)`),
    products: products.map((p) => `${p.name} (${(p.price_cents / 100).toFixed(2)})`),
    teams: teams.map((t) => `${t.name}${t.city ? ` - ${t.city}` : ''}`)
  };
}

async function localReply(message, lang = 'en') {
  const m = message.toLowerCase();
  const facts = await clubFacts();
  const pitchText = facts.pitches.length ? facts.pitches.join('; ') : (lang === 'km' ? 'ទីលានរបស់យើង' : 'our pitches');
  const productText = facts.products.length ? facts.products.join(', ') : (lang === 'km' ? 'សម្លៀកបំពាក់ និងឧបករណ៍កីឡា' : 'club gear and equipment');
  const teamText = facts.teams.length ? facts.teams.join('; ') : '';

  if (lang === 'km') {
    if (/\b(hi|hello|hey|sabaidee)\b|សួស្តី/.test(m)) {
      return 'សួស្តី! ខ្ញុំគឺ Sunny AI ជំនួយការរបស់ក្លឹប។ ខ្ញុំអាចជួយអំពីការកក់ទីលាន ហាង ក្រុម អ្នកលេង គណនី និងបណ្តាញសង្គម។ តើអ្នកត្រូវការអ្វី?';
    }
    if (/(book|booking|pitch|field|stadium|reserve|slot|court)/.test(m) || /កក់|ទីលាន/.test(message)) {
      return `ដើម្បីកក់ទីលាន៖ បើកទំព័រ Stadium ជ្រើសទីលាន និងកាលបរិច្ឆេទ បន្ទាប់មកចុចម៉ោងទំនេរ។ អ្នកអាចកក់ ១ ដល់ ៤ ម៉ោង។ ទីលានបច្ចុប្បន្ន៖ ${pitchText}។ ការកក់នឹងស្ថិតក្នុងស្ថានភាពរង់ចាំ ហើយបុគ្គលិកនឹងបញ្ជាក់។ អ្នកអាចលុបចោលបាននៅ Profile > My bookings។`;
    }
    if (/(shop|buy|product|jersey|shirt|ball|boot|price|order|delivery|cart)/.test(m) || /ហាង|ទិញ/.test(message)) {
      return `ហាង Sunny លក់ ${productText}។ បន្ថែមទៅកន្ត្រក រួចបញ្ជាទិញដោយបំពេញឈ្មោះ លេខទូរស័ព្ទ និងអាសយដ្ឋាន។ ការទូទាត់ធ្វើនៅពេលមកយក ឬដឹកជញ្ជូន ហើយបុគ្គលិកនឹងធ្វើបច្ចុប្បន្នភាពស្ថានភាព។`;
    }
    if (/(team|coach|leader|join|squad)/.test(m) || /ក្រុម|គ្រូ/.test(message)) {
      return `ក្រុមនីមួយៗមាន អ្នកដឹកនាំ (leader) គ្រូបង្វឹក (coach) និងសមាជិក។ សមាជិកអាចស្នើបង្កើតក្រុមនៅ Community > Teams ហើយម្ចាស់ក្លឹប អ្នកគ្រប់គ្រង ឬបុគ្គលិកនឹងពិនិត្យសំណើ។ Staff, admin និង owner អាចបង្កើតក្រុមដោយផ្ទាល់។ អ្នកដឹកនាំអាចតម្លើងសមាជិកជា coach ផ្ទេរតំណែង leader ឬដកសមាជិក។${teamText ? ` ក្រុមនៅក្លឹប៖ ${teamText}។` : ''}`;
    }
    if (/(player|footballer)/.test(m) || /អ្នកលេង/.test(message)) {
      return 'បើក Community > Players ដើម្បីមើលព័ត៌មាន និងប្រវត្តិរូបអ្នកលេងនៅ Sunny Sport Club។';
    }
    if (/(password|forgot|recover|reset|login|sign in|account|email|register)/.test(m) || /ពាក្យសម្ងាត់|គណនី/.test(message)) {
      return 'សម្រាប់គណនី៖ ចុច Sign in រួច "Forgot password" ហើយបញ្ចូលអ៊ីមែល។ តំណដើម្បីស្តារគណនីនឹងត្រូវបង្កើត - ក្នុងការដំណើរការក្នុងតំបន់ តំណនេះបង្ហាញនៅលើអេក្រង់ និងក្នុង console។ បើកតំណ កំណត់ពាក្យសម្ងាត់ថ្មី ហើយចូលម្តងទៀត។ អ្នកអាចផ្លាស់ប្តូរពាក្យសម្ងាត់នៅ Profile > Security។';
    }
    if (/(facebook|tiktok|telegram|social|connect|follow)/.test(m)) {
      return 'ចូល Profile > Social links ដើម្បីបន្ថែមគណនី Facebook, TikTok និង Telegram។ ការចូលដោយ Facebook/TikTok ពិតប្រាកដត្រូវការ app credentials ពីក្រុមហ៊ុនទាំងនោះ។';
    }
    if (/(admin|staff|owner|role|permission)/.test(m)) {
      return 'តួនាទី៖ owner (សិទ្ធិទាំងអស់), admin (គ្រប់គ្រងសមាជិក និងក្លឹប), staff (ហាង ទីលាន ការកក់ ការបញ្ជាទិញ អ្នកលេង និងក្រុម), user (ហាង ការកក់ និងស្នើសុំក្រុម)។ ឧបករណ៍បុគ្គលិកនៅ Profile > Admin panel។';
    }
    if (/(open|hour|time|location|address|contact|phone|where)/.test(m)) {
      return 'ទីលាន Sunny Sport Club បើករៀងរាល់ថ្ងៃពី ០៨:០០ ដល់ ២១:០០។ ថ្ងៃធ្វើការ៖ $10 ចាប់ពី ០៨:០០-១៧:០០ និង $15 ចាប់ពី ១៧:០០-២១:០០។ ចុងសប្តាហ៍៖ $15 និង $20 តាមម៉ោងដូចគ្នា។ សូមមើលតំណទំនាក់ទំនងនៅផ្នែកខាងក្រោមគេហទំព័រ។';
    }
    return 'ខ្ញុំជា Sunny AI។ ខ្ញុំអាចជួយអំពី ការកក់ទីលាន ហាង ក្រុម អ្នកលេង គណនី និងតំណសង្គម។ សាកសួរថា "តើខ្ញុំកក់ទីលានដោយរបៀបណា?"។';
  }

  if (/\b(hi|hello|hey|sabaidee|good morning|good evening)\b/.test(m)) {
    return "Hello! I'm Sunny AI, the club helper. I can help with stadium booking, the shop, teams, player pages, accounts and social links. What do you need?";
  }
  if (/(book|booking|pitch|field|stadium|reserve|slot|court)/.test(m)) {
    return `To book a pitch: open Stadium, pick a pitch, choose a date, then tap the available hour slots. You can book 1-4 hours. Current pitches: ${pitchText}. A booking starts as pending and staff confirm it at the club. You can cancel it from your Profile > My bookings.`;
  }
  if (/(shop|buy|product|jersey|shirt|ball|boot|price|order|delivery|cart)/.test(m)) {
    return `The Sunny shop sells ${productText}. Add items to your cart, then checkout with your name, phone and delivery address. Orders are paid at pickup/delivery and staff update the order status. See Shop for everything in stock.`;
  }
  if (/(team|coach|leader|join|squad)/.test(m)) {
    return `Teams have a leader who manages the squad, a coach who trains it, and members. Users can request a team from Community > Teams; owner, admin or staff reviews the request. Staff and above can create a team directly. The leader can promote a member to coach, transfer leadership, or remove members.${teamText ? ` Teams at the club: ${teamText}.` : ''}`;
  }
  if (/(player|footballer)/.test(m)) {
    return 'Open Community > Players to see player profiles and information from Sunny Sport Club.';
  }
  if (/(password|forgot|recover|reset|login|sign in|account|email|register)/.test(m)) {
    return 'For accounts: tap Sign in, then "Forgot password" and enter your email. A recovery link is created - in this local setup the link is shown on screen and printed in the server console. In production you would send it by email. Open the link, set a new password, and sign in. You can also change your password from Profile > Security.';
  }
  if (/(facebook|tiktok|telegram|social|connect|follow)/.test(m)) {
    return 'Go to Profile > Social links to add your Facebook, TikTok and Telegram handles. The club pages are also linked from the footer so you can follow us. Real "sign in with Facebook/TikTok" needs developer app credentials - the fields are ready for that integration.';
  }
  if (/(admin|staff|owner|role|permission)/.test(m)) {
    return 'Roles: owner (all permissions), admin (members and club management), staff (shop, pitches, bookings, orders, players), user (shop, booking, community). Staff tools are in Profile > Admin panel. Demo logins are listed in the README.';
  }
  if (/(open|hour|time|location|address|contact|phone|where)/.test(m)) {
    return 'Sunny Sport Club courts are open daily from 08:00 to 21:00. Weekday rates are $10 from 08:00-17:00 and $15 from 17:00-21:00; weekend rates are $15 and $20 for those periods. Visit the footer for club contact links.';
  }
  return `I'm Sunny AI. I can help with booking a pitch, shopping, teams, players, accounts and social links. Try asking "How do I book a pitch?" or "What products do you sell?"`;
}

async function llmReply(message, lang = 'en') {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const facts = await clubFacts();
  const system = `You are Sunny AI, a friendly helper for Sunny Sport Club, a football club with a shop, stadium booking and fan community.
Keep answers short (2-5 sentences), practical and in the user's language when possible.${lang === 'km' ? ' The user prefers Khmer, so answer in Khmer.' : ''}
Club facts: pitches: ${facts.pitches.join('; ') || 'none yet'}. Shop: ${facts.products.join(', ') || 'club gear'}. Teams: ${facts.teams.join('; ') || 'none yet'}.
Never invent prices, availability or policies that are not in these facts. For payments, say orders are paid at pickup/delivery.`;
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: message }],
        max_tokens: 300,
        temperature: 0.5
      }),
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  }
}

async function chat(ctx) {
  rateLimit(`ai:${ctx.user?.id || ctx.ip}`, 20, 60_000);
  const message = text(ctx.body.message, 'Message', { max: 1000 });
  const lang = ctx.body.lang === 'km' ? 'km' : 'en';
  const llm = await llmReply(message, lang);
  return {
    reply: llm || await localReply(message, lang),
    source: llm ? 'llm' : 'local',
    suggestions: lang === 'km'
      ? ['តើខ្ញុំកក់ទីលានដោយរបៀបណា?', 'ហាងមានអ្វីខ្លះ?', 'ក្រុមដំណើរការដោយរបៀបណា?', 'ខ្ញុំភ្លេចពាក្យសម្ងាត់']
      : ['How do I book a pitch?', 'What is in the shop?', 'How do teams work?', 'I forgot my password']
  };
}

export const aiRoutes = [
  route('POST', '/api/ai/chat', chat)
];
