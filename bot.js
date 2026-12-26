const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, makeCacheableSignalKeyStore, Browsers } = require('baileys');
const pino = require('pino');

const logger = pino({ level: 'silent' });
const BOUTIQUES = {};
const sessionsClients = {};
let numeroActif = 'defaut';
let sockGlobal = null;
let estConnecte = false;

function obtenirBoutique(numero) {
  const num = (numero || 'defaut').replace(/[^0-9]/g, '') || 'defaut';
  if (!BOUTIQUES[num]) {
    BOUTIQUES[num] = {
      numeroBot: num,
      nomBoutique: "Ma Boutique",
      logoBase64: "https://unsplash.com",
      numeroVendeur: num !== 'defaut' ? num : "2250749565720",
      zoneLivraison: "Partout à Abidjan (1 000 FCFA)",
      catalogue: [
        {
          lot: "Téléphones",
          nom: "Tecno Spark 20",
          prix: "75 000 FCFA",
          stock: 3,
          imageBase64: "https://unsplash.com",
          lien: ""
        },
        {
          lot: "Accessoires",
          nom: "Incassable + Fourreau",
          prix: "3 000 FCFA",
          stock: 10,
          imageBase64: "https://unsplash.com",
          lien: ""
        }
      ],
      commandes: []
    };
  }
  return BOUTIQUES[num];
}

function obtenirImageSource(imgStr) {
  if (!imgStr) return null;
  if (imgStr.startsWith('data:image')) {
    const base64Data = imgStr.split(',')[1];
    return Buffer.from(base64Data, 'base64');
  }
  if (imgStr.startsWith('http')) {
    return { url: imgStr };
  }
  return null;
}

function obtenirLots(catalogue) {
  const lots = [];
  catalogue.forEach(art => {
    const l = (art.lot || 'Général').trim();
    if (!lots.includes(l)) lots.push(l);
  });
  return lots;
}

function traiterMessageClient(expediteur, texte) {
  const msg = texte.trim();
  const msgLower = msg.toLowerCase();
  const boutique = obtenirBoutique(numeroActif);

  if (['bonjour', 'salut', 'menu', '0'].includes(msgLower)) {
    sessionsClients[expediteur] = { etape: 'MENU' };
    return {
      imageLogo: obtenirImageSource(boutique.logoBase64),
      reponseClient: `👋 *Bienvenue chez ${boutique.nomBoutique} !*\nComment puis-je vous aider ?\n\n1️⃣ Voir nos rayons (Lots) & Commander\n2️⃣ Nos horaires & Livraison\n\n_Répondez par 1 ou 2._`
    };
  }

  const session = sessionsClients[expediteur] || { etape: 'MENU' };

  if (session.etape === 'MENU') {
    if (msgLower === '1') {
      const lots = obtenirLots(boutique.catalogue);
      if (lots.length === 0) return { reponseClient: "Aucun article disponible. Tapez *0* pour le menu." };
      sessionsClients[expediteur] = { etape: 'CHOIX_LOT', lots };
      const listeLots = lots.map((l, i) => `*${i + 1}.* 📂 ${l}`).join('\n');
      return { reponseClient: `🛍️ *RAYONS DE ${boutique.nomBoutique.toUpperCase()} :*\n\n${listeLots}\n\n_Tapez le numéro du rayon (1 à ${lots.length}) ou 0._` };
    }
    if (msgLower === '2') {
      return { reponseClient: `ℹ️ *INFOS & PAIEMENTS :*\n\n📍 *Livraison :* ${boutique.zoneLivraison}\n⏰ *Horaires :* Lun - Sam, 08h00 à 20h00\n💳 *Paiements :* Espèces, Orange Money, MTN MoMo, Wave\n\n👉 Tapez *0* pour revenir au menu.` };
    }
  }

  if (session.etape === 'CHOIX_LOT') {
    const idxLot = parseInt(msgLower, 10) - 1;
    if (!isNaN(idxLot) && session.lots && session.lots[idxLot]) {
      const lotChoisi = session.lots[idxLot];
      const articlesDuLot = boutique.catalogue.map((art, indexGlobal) => ({ ...art, indexGlobal })).filter(art => (art.lot || 'Général').trim() === lotChoisi);
      sessionsClients[expediteur] = { etape: 'CHOIX_ARTICLE', articlesDuLot };

      const cartesArticles = articlesDuLot.map((art, i) => {
        const etat = art.stock > 0 ? `🟢 En stock (${art.stock})` : `🔴 ÉPUISÉ`;
        const lien = art.lien ? `\n🔗 Lien produit : ${art.lien}` : '';
        return {
          image: obtenirImageSource(art.imageBase64),
          texte: `*${i + 1}. ${art.nom}* — *${art.prix}*\nStatut : ${etat}${lien}`
        };
      });

      return {
        enteteRayon: `📂 *RAYON : ${lotChoisi.toUpperCase()}*`,
        cartesArticles,
        piedRayon: `👉 _Tapez le numéro de l'article (1 à ${articlesDuLot.length}) pour commander, ou 0._`
      };
    }
    return { reponseClient: "❌ Rayon invalide. Tapez le numéro correspondant ou *0*." };
  }

  if (session.etape === 'CHOIX_ARTICLE') {
    const idxArt = parseInt(msgLower, 10) - 1;
    if (!isNaN(idxArt) && session.articlesDuLot && session.articlesDuLot[idxArt]) {
      const artSel = session.articlesDuLot[idxArt];
      const artReel = boutique.catalogue[artSel.indexGlobal];
      if (!artReel || artReel.stock <= 0) return { reponseClient: `🔴 Désolé, *${artSel.nom}* est **ÉPUISÉ**. Tapez *0* pour le menu.` };
      sessionsClients[expediteur] = { etape: 'ATTENTE_ADRESSE', indexGlobal: artSel.indexGlobal };
      return { reponseClient: `✅ Choix : *${artReel.nom}* (${artReel.prix}).\n\n📍 Écrivez votre *quartier / lieu de livraison* et *numéro de téléphone* :` };
    }
    return { reponseClient: "❌ Choix invalide. Tapez le numéro de l'article ou *0*." };
  }

  if (session.etape === 'ATTENTE_ADRESSE') {
    const artReel = boutique.catalogue[session.indexGlobal];
    if (!artReel || artReel.stock <= 0) {
      sessionsClients[expediteur] = { etape: 'MENU' };
      return { reponseClient: "🔴 Article épuisé à l'instant. Tapez *0*." };
    }
    artReel.stock -= 1;
    const numeroClient = expediteur.split('@')[0].replace(/[^0-9]/g, '');
    const idCmd = Date.now().toString().slice(-5);
    const lienContact = "https://wa.me" + "/" + numeroClient;
    boutique.commandes.unshift({ id: idCmd, produit: artReel.nom, prix: artReel.prix, client: numeroClient, infosLivraison: msg, statut: 'EN_ATTENTE', indexGlobal: session.indexGlobal });
    sessionsClients[expediteur] = { etape: 'MENU' };
    return {
      reponseClient: `🎉 *COMMANDE #${idCmd} CONFIRMÉE !*\n\n📦 *Article :* ${artReel.nom}\n💰 *Prix :* ${artReel.prix}\n📍 *Livraison :* ${msg}\n\nUn conseiller va vous contacter très rapidement. Merci !\n_Tapez *0* pour le menu._`,
      alerteVendeur: `🚨 *NOUVELLE COMMANDE #${idCmd} (${boutique.nomBoutique})*\n\n📦 *Produit :* ${artReel.nom} (Reste : ${artReel.stock})\n💰 *Prix :* ${artReel.prix}\n📍 *Client :* ${msg}\n📲 *Contacter :* ${lienContact}`
    };
  }
  return null;
}

async function demarrerBot() {
  const { state, saveCreds } = await useMultiFileAuthState('session_bot');
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({
    version, logger,
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    browser: Browsers.ubuntu('Chrome'),
    printQRInTerminal: false, connectTimeoutMs: 60000, keepAliveIntervalMs: 10000, syncFullHistory: false
  });
  sockGlobal = sock;
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', (u) => {
    if (u.connection === 'open') {
      estConnecte = true;
      if (sock.user && sock.user.id) {
        numeroActif = sock.user.id.split(':')[0].split('@')[0];
        obtenirBoutique(numeroActif);
      }
    } else if (u.connection === 'close') {
      estConnecte = false;
      if (u.lastDisconnect?.error?.output?.statusCode !== 401) setTimeout(() => demarrerBot(), 3000);
    }
  });
  sock.ev.on('messages.upsert', async ({ messages }) => {
    const m = messages[0];
    if (!m.message || m.key.fromMe || m.key.remoteJid.endsWith('@g.us')) return;
    const text = m.message.conversation || m.message.extendedTextMessage?.text || "";
    if (!text) return;
    const jidClient = m.key.remoteJidAlt || m.key.remoteJid;
    const boutique = obtenirBoutique(numeroActif);
    const res = traiterMessageClient(jidClient, text);

    if (res?.cartesArticles) {
      await sock.sendMessage(m.key.remoteJid, { text: res.enteteRayon }, { quoted: m });
      for (const carte of res.cartesArticles) {
        if (carte.image) {
          await sock.sendMessage(m.key.remoteJid, { image: carte.image, caption: carte.texte });
        } else {
          await sock.sendMessage(m.key.remoteJid, { text: carte.texte });
        }
      }
      await sock.sendMessage(m.key.remoteJid, { text: res.piedRayon });
    } else if (res?.reponseClient) {
      if (res.imageLogo) {
        await sock.sendMessage(m.key.remoteJid, { image: res.imageLogo, caption: res.reponseClient }, { quoted: m });
      } else {
        await sock.sendMessage(m.key.remoteJid, { text: res.reponseClient }, { quoted: m });
      }
    }

    if (res?.alerteVendeur && boutique.numeroVendeur) {
      try {
        const [verif] = await sock.onWhatsApp(boutique.numeroVendeur);
        if (verif?.exists) await sock.sendMessage(verif.jid, { text: res.alerteVendeur });
      } catch (e) {}
    }
  });
}

module.exports = { obtenirBoutique, demarrerBot, getEtat: () => ({ estConnecte, sockGlobal }), setNumeroActif: (n) => { numeroActif = n; } };
