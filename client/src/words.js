// المبلغ بالحروف الفرنسية، كما يُكتب أسفل البونات والفواتير
const U = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
const T = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];
function under100(n, last) {
  if (n < 20) return U[n];
  const t = Math.floor(n / 10), r = t === 7 || t === 9 ? n - (t - 1) * 10 : n % 10;
  if (!r) return n === 80 && last ? 'quatre-vingts' : T[t];
  return T[t] + ((r === 1 || r === 11) && t < 8 ? ' et ' : '-') + U[r];
}
// last: لا يتبعه «mille»، فتأخذ cent وvingt علامة الجمع
function under1000(n, last) {
  const h = Math.floor(n / 100), r = n % 100;
  if (!h) return under100(r, last);
  return [h > 1 ? `${U[h]} cent${!r && last ? 's' : ''}` : 'cent', r ? under100(r, last) : ''].filter(Boolean).join(' ');
}
export function words(n) {
  if (!n) return 'zéro';
  const out = [], b = Math.floor(n / 1e9), m = Math.floor(n / 1e6) % 1000, k = Math.floor(n / 1000) % 1000, r = n % 1000;
  if (b) out.push(`${words(b)} milliard${b > 1 ? 's' : ''}`);
  if (m) out.push(`${under1000(m, true)} million${m > 1 ? 's' : ''}`);
  if (k) out.push(k === 1 ? 'mille' : `${under1000(k, false)} mille`);
  if (r) out.push(under1000(r, true));
  return out.join(' ');
}
export function dirhams(cents) {
  const d = Math.floor(cents / 100), c = cents % 100;
  const de = d >= 1e6 && d % 1e6 === 0 ? 'de ' : '';
  return `${words(d)} ${de}dirham${d > 1 ? 's' : ''}${c ? ` et ${words(c)} centime${c > 1 ? 's' : ''}` : ''}`;
}
