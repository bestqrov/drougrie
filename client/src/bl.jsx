import { date, dateTime, dmy, money, num } from './lib.jsx';
import { dirhams } from './words.js';

const UNIT = { 'حبة': '', 'متر': 'm', 'كيلو': 'kg', 'لتر': 'L', 'صندوق': 'caisse', 'كيس': 'sac', 'علبة': 'boîte', 'لفة': 'rouleau' };
const CITY = { marrakech: 'Marrakech', agadir: 'Agadir' };

const From = ({ doc, shop }) => <div className="from"><i>{(shop.name || '?').replace(/^ال/, '')[0]}</i><div><b dir="auto">{shop.name}</b>{shop.address && <span dir="auto">{shop.address}</span>}<span>{[CITY[doc.branch], shop.phone && `Tél : ${shop.phone}`].filter(Boolean).join(' · ')}</span>{shop.ice && <span>ICE : {shop.ice}</span>}</div></div>;

const KIND = { sale: ['Bon de livraison', 'le présent BL'], quote: ['Devis', 'le présent devis'], order: ['Bon de commande', 'le présent bon de commande'] };

// بون التسليم والدوفي والطلبية: بالفرنسية، مصممة لورق A5
export function DeliveryNote({ doc, shop }) {
  const bl = doc.type === 'sale', advance = doc.advance ?? 0, refs = doc.lines.some((l) => l.ref), [title, these] = KIND[doc.type];
  const tva = doc.withTva ? Math.round(doc.total / 5) : 0, net = doc.total + tva, due = bl || advance ? net - doc.paid - advance : 0;
  return <article className="bl" dir="ltr" lang="fr">
    <header><From doc={doc} shop={shop} />
      <div className="kind"><h2>{title}</h2><dl><dt>N°</dt><dd>{doc.number}</dd><dt>Date</dt><dd>{bl ? dateTime(doc.at) : date(doc.at)}</dd>{doc.due && <><dt>{doc.type === 'quote' ? 'Valable jusqu’au' : 'Livraison prévue'}</dt><dd>{dmy(doc.due)}</dd></>}</dl></div></header>
    {doc.status === 'cancelled' && <p className="annul">ANNULÉ</p>}
    <div className="to"><span>Client</span><b dir="auto">{doc.party?.name ?? 'Client comptoir'}</b>{doc.party?.phone && <span>Tél : {doc.party.phone}</span>}{doc.party?.ice && <span>ICE : {doc.party.ice}</span>}</div>
    <table><thead><tr>{refs && <th className="ref">Référence</th>}<th>Désignation</th><th className="n">Qté</th><th className="n">P.U{tva > 0 && ' HT'}</th><th className="n">Montant{tva > 0 && ' HT'}</th></tr></thead>
      <tbody>{doc.lines.map((l, i) => <tr key={i}>{refs && <td className="ref">{l.ref}</td>}<td><bdi>{l.name}</bdi></td><td className="n">{num(l.qty)}{UNIT[l.unit] && <small> {UNIT[l.unit]}</small>}</td><td className="n">{money(l.price)}</td><td className="n">{money(l.total)}</td></tr>)}</tbody></table>
    <div className="foot">
      <div className="sums"><p className="count">{doc.lines.length} article{doc.lines.length > 1 ? 's' : ''}</p>
        <dl>{doc.discount > 0 && <><dt>Total</dt><dd>{money(doc.subtotal)}</dd><dt>Remise</dt><dd>− {money(doc.discount)}</dd></>}{tva > 0 && <><dt>Total HT</dt><dd>{money(doc.total)}</dd><dt>TVA 20 %</dt><dd>{money(tva)}</dd></>}<dt className="net">{tva > 0 ? 'Total TTC' : bl ? 'Net à payer' : 'Total'}</dt><dd className="net">{money(net)} <small>DH</small></dd>{advance > 0 && <><dt>Avance versée</dt><dd>− {money(advance)}</dd></>}{bl && (due > 0 || (advance > 0 && doc.paid > 0)) && <><dt>Payé</dt><dd>{money(doc.paid)}</dd></>}{(due > 0 || advance > 0) && <><dt className="due">Reste à payer</dt><dd className="due">{money(due)}</dd></>}</dl></div>
      <p className="letters">Arrêté {these} à la somme de : <b>{dirhams(net)}</b>{tva > 0 && ' TTC'}</p>
      {doc.note && <p>Note : <bdi>{doc.note}</bdi></p>}
      <div className="sign"><div>{doc.type === 'quote' ? 'Bon pour accord (client)' : 'Signature du client'}</div><div>Cachet et signature</div></div>
      <p className="end-note">{shop.footer && <bdi>{shop.footer}</bdi>}<span>{doc.user?.name && <>Vendeur : <bdi>{doc.user.name}</bdi> · </>}Imprimé le {date(new Date())}</span></p>
    </div>
  </article>;
}

// الفاتورة A4: أسطر البونات مجموعة، ثم المجموع بدون ضريبة والضريبة والمجموع النهائي
export function Invoice({ doc, shop }) {
  const refs = doc.lines.some((l) => l.ref), cols = refs ? 5 : 4;
  const legal = [shop.ice && `ICE : ${shop.ice}`, shop.taxId && `IF : ${shop.taxId}`, shop.rc && `RC : ${shop.rc}`, shop.patente && `Patente : ${shop.patente}`].filter(Boolean).join('  ·  ');
  return <article className="bl fac" dir="ltr" lang="fr">
    <header><From doc={doc} shop={{ ...shop, ice: '' }} /><div className="kind"><h2>Facture</h2><dl><dt>N°</dt><dd>{doc.number}</dd><dt>Date</dt><dd>{date(doc.at)}</dd></dl></div></header>
    {doc.status === 'cancelled' && <p className="annul">ANNULÉE</p>}
    <div className="to"><span>Client</span><b dir="auto">{doc.party.name}</b>{doc.party.address && <span dir="auto">{doc.party.address}</span>}{doc.party.ice && <span>ICE : {doc.party.ice}</span>}</div>
    <table><thead><tr>{refs && <th className="ref">Référence</th>}<th>Désignation</th><th className="n">Qté</th><th className="n">P.U HT</th><th className="n">Montant HT</th></tr></thead>
      {doc.sales.map((s) => <tbody key={s.number}><tr className="grp"><td colSpan={cols}>{s.number} du {date(s.at)}</td></tr>{doc.lines.filter((l) => l.bl === s.number).map((l, i) => <tr key={i}>{refs && <td className="ref">{l.ref}</td>}<td><bdi>{l.name}</bdi></td><td className="n">{num(l.qty)}{UNIT[l.unit] && <small> {UNIT[l.unit]}</small>}</td><td className="n">{money(l.price)}</td><td className="n">{money(l.total)}</td></tr>)}</tbody>)}</table>
    <div className="foot">
      <div className="sums"><p className="count">{doc.sales.length} bon{doc.sales.length > 1 ? 's' : ''} de livraison · {doc.year}</p>
        <dl>{doc.discount > 0 && <><dt>Total brut HT</dt><dd>{money(doc.subtotal)}</dd><dt>Remise</dt><dd>− {money(doc.discount)}</dd></>}<dt>Total HT</dt><dd>{money(doc.ht)}</dd><dt>TVA {doc.rate} %</dt><dd>{money(doc.tva)}</dd><dt className="net">Total TTC</dt><dd className="net">{money(doc.total)} <small>DH</small></dd></dl></div>
      <p className="letters">Arrêtée la présente facture à la somme de : <b>{dirhams(doc.total)}</b> TTC</p>
      <div className="sign one"><div>Cachet et signature</div></div>
      <p className="end-note legal">{legal}</p>
    </div>
  </article>;
}
