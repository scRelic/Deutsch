import { persons, prepareWord, type WordFields } from './data'

type Grammar = Omit<WordFields, 'category' | 'level' | 'german' | 'ukrainian' | 'example' | 'exampleTranslation'>
type Seed = [WordFields['category'], string, string, string, string, Grammar?]

function verb(forms: [string, string, string, string, string, string], preterite: string, participle: string, auxiliary: 'haben' | 'sein'): Grammar {
  return { present: Object.fromEntries(persons.map((person, index) => [person, forms[index]])), preterite, participle, auxiliary }
}

// Keep the first 14 IDs aligned with reviews from the original app.
const seed: Seed[] = [
  ['phrase', 'Hallo', 'Привіт', 'Hallo, wie heißt du?', 'Привіт, як тебе звати?'],
  ['phrase', 'Danke', 'Дякую', 'Danke für deine Hilfe!', 'Дякую за твою допомогу!'],
  ['phrase', 'Bitte', 'Будь ласка', 'Ein Glas Wasser, bitte.', 'Склянку води, будь ласка.'],
  ['phrase', 'Tschüss', 'Бувай', 'Tschüss, bis morgen!', 'Бувай, до завтра!'],
  ['noun', 'Kaffee', 'Кава', 'Ich trinke gern Kaffee.', 'Я люблю пити каву.', { article: 'der', plural: 'Kaffees' }],
  ['noun', 'Brot', 'Хліб', 'Das Brot ist frisch.', 'Хліб свіжий.', { article: 'das', plural: 'Brote' }],
  ['noun', 'Wasser', 'Вода', 'Das Wasser ist kalt.', 'Вода холодна.', { article: 'das', plural: 'Wässer (сорти води)' }],
  ['noun', 'Apfel', 'Яблуко', 'Ich esse einen Apfel.', 'Я їм яблуко.', { article: 'der', plural: 'Äpfel' }],
  ['noun', 'Bahnhof', 'Вокзал', 'Wo ist der Bahnhof?', 'Де вокзал?', { article: 'der', plural: 'Bahnhöfe' }],
  ['noun', 'Fahrkarte', 'Квиток', 'Ich brauche eine Fahrkarte.', 'Мені потрібен квиток.', { article: 'die', plural: 'Fahrkarten' }],
  ['noun', 'Koffer', 'Валіза', 'Mein Koffer ist schwer.', 'Моя валіза важка.', { article: 'der', plural: 'Koffer' }],
  ['noun', 'Zimmer', 'Кімната', 'Das Zimmer ist klein.', 'Кімната маленька.', { article: 'das', plural: 'Zimmer' }],
  ['noun', 'Fenster', 'Вікно', 'Das Fenster ist offen.', 'Вікно відчинене.', { article: 'das', plural: 'Fenster' }],
  ['noun', 'Tisch', 'Стіл', 'Das Buch liegt auf dem Tisch.', 'Книжка лежить на столі.', { article: 'der', plural: 'Tische' }],
  ['verb', 'sein', 'Бути', 'Ich bin müde.', 'Я втомився.', verb(['bin', 'bist', 'ist', 'sind', 'seid', 'sind'], 'war', 'gewesen', 'sein')],
  ['verb', 'haben', 'Мати', 'Wir haben Zeit.', 'У нас є час.', verb(['habe', 'hast', 'hat', 'haben', 'habt', 'haben'], 'hatte', 'gehabt', 'haben')],
  ['verb', 'gehen', 'Іти', 'Wir gehen nach Hause.', 'Ми йдемо додому.', verb(['gehe', 'gehst', 'geht', 'gehen', 'geht', 'gehen'], 'ging', 'gegangen', 'sein')],
  ['verb', 'lernen', 'Вчити', 'Ich lerne Deutsch.', 'Я вчу німецьку.', verb(['lerne', 'lernst', 'lernt', 'lernen', 'lernt', 'lernen'], 'lernte', 'gelernt', 'haben')],
  ['verb', 'essen', 'Їсти', 'Er isst einen Apfel.', 'Він їсть яблуко.', verb(['esse', 'isst', 'isst', 'essen', 'esst', 'essen'], 'aß', 'gegessen', 'haben')],
  ['adjective', 'gut', 'Добрий, хороший', 'Das Buch ist gut.', 'Книжка хороша.', { comparative: 'besser', superlative: 'am besten' }],
  ['adjective', 'klein', 'Маленький', 'Der Hund ist klein.', 'Пес маленький.', { comparative: 'kleiner', superlative: 'am kleinsten' }],
  ['adjective', 'groß', 'Великий', 'Das Haus ist groß.', 'Будинок великий.', { comparative: 'größer', superlative: 'am größten' }],
  ['adverb', 'heute', 'Сьогодні', 'Heute arbeite ich.', 'Сьогодні я працюю.'],
  ['adverb', 'gern', 'Охоче, із задоволенням', 'Ich lese gern.', 'Я люблю читати.'],
  ['pronoun', 'ich', 'Я', 'Ich wohne in Berlin.', 'Я живу в Берліні.'],
  ['pronoun', 'wir', 'Ми', 'Wir sind zu Hause.', 'Ми вдома.'],
  ['preposition', 'mit', 'З, разом із', 'Ich fahre mit dem Bus.', 'Я їду автобусом.'],
  ['conjunction', 'und', 'І, та', 'Ich kaufe Brot und Milch.', 'Я купую хліб і молоко.'],
  ['numeral', 'zwei', 'Два', 'Ich habe zwei Bücher.', 'У мене дві книжки.'],
  ['numeral', 'drei', 'Три', 'Hier sind drei Stühle.', 'Тут три стільці.'],
]

export function starterWords() {
  const createdAt = new Date().toISOString()
  return seed.map(([category, german, ukrainian, example, exampleTranslation, grammar], index) => ({
    ...prepareWord({ category, german, ukrainian, example, exampleTranslation, level: 'A1', ...grammar }, createdAt),
    id: index + 1,
  }))
}
