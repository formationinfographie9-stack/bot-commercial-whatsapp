const express = require('express');
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, makeCacheableSignalKeyStore, Browsers } = require('baileys');
const pino = require('pino');

process.on('unhandledRejection', () => {});
process.on('uncaughtException', () => {});

const app = express();
const PORT = process.env.PORT || 3000;
const logger = pino({ level: 'silent' });

// Numéro WhatsApp du gérant de la boutique qui reçoit les alertes de commandes (sans +)
const NUMERO_VENDEUR = "2250749565720";

let sockGlobal = null;
let estConnecte = false;
const sessionsClients = {};

const CATALOGUE = {
  "1": { nom: "Écouteurs Bluetooth Pro", prix: "8 000 FCFA" },
  "2": { nom: "Chargeur Rapide 33W", prix: "5 000 FCFA" },
  "3": { nom: "Montre Connectée Sport", prix: "15 000 FCFA" }
};

function traiterMessageClient(expediteur, texte) {
  const msg = texte.trim().toLowerCase();

  if (msg === 'bonjour' || msg === 'salut' || msg === 'menu' || msg === '0') {
    sessionsClients[expediteur] = { etape: 'MENU' };
    return {
      reponseClient:
        "👋 *Bienvenue chez TechStore Démo !*\n" +
        "Comment puis-je vous aider aujourd'hui ?\n\n" +
        "1️⃣ Voir notre catalogue\n" +
        "2️⃣ Passer une commande\n" +
        "3️⃣ Nos horaires & Paiements\n\n" +
        "_Répondez simplement par le chiffre de votre choix._"
    };
  }

  const session = sessionsClients[expediteur] || { etape: 'MENU' };

  if (session.etape === 'MENU') {
    if (msg === '1') {
      return {
        reponseClient:
          "🛍️ *NOTRE CATALOGUE :*\n\n" +
          "• *Article 1 :* Écouteurs Bluetooth Pro — *8 000 FCFA*\n" +
          "• *Article 2 :* Chargeur Rapide 33W — *5 000 FCFA*\n" +
          "• *Article 3 :* Montre Connectée Sport — *15 000 FCFA*\n\n" +
          "👉 Tapez *2* pour commander ou *0* pour revenir au menu."
      };
    }
    if (msg === '2') {
      sessionsClients[expediteur] = { etape: 'CHOIX_PRODUIT' };
      return {
        reponseClient:
          "🛒 *PASSER UNE COMMANDE*\n" +
          "Quel article souhaitez-vous commander ?\n\n" +
          "1️⃣ Écouteurs Bluetooth Pro (8 000 FCFA)\n" +
          "2️⃣ Chargeur Rapide 33W (5 000 FCFA)\n" +
          "3️⃣ Montre Connectée Sport (15 000 FCFA)\n\n" +
          "_Tapez 1, 2 ou 3 (ou 0 pour annuler)._"
      };
    }
    if (msg === '3') {
      return {
        reponseClient:
          "ℹ️ *INFOS & PAIEMENTS :*\n\n" +
          "📍 *Zone de livraison :* Partout à Abidjan (1 000 FCFA)\n" +
          "⏰ *Horaires :* Lun - Sam, 08h00 à 20h00\n" +
          "💳 *Paiements acceptés :* Espèces à la livraison, Orange Money, MTN MoMo, Wave.\n\n" +
          "👉 Tapez *0* pour revenir au menu."
      };
    }
  }

  if (session.etape === 'CHOIX_PRODUIT') {
    if (CATALOGUE[msg]) {
      sessionsClients[expediteur] = {
        etape: 'ATTENTE_ADRESSE',
        produit: CATALOGUE[msg]
      };
      return {
        reponseClient:
          `✅ Vous avez choisi : *${CATALOGUE[msg].nom}* (${CATALOGUE[msg].prix}).\n\n` +
          "📍 Veuillez maintenant écrire votre *quartier / lieu de livraison* et votre *numéro de téléphone* :"
      };
    } else {
      return {
        reponseClient: "❌ Choix invalide. Tapez *1*, *2* ou *3* pour choisir un article (ou *0* pour annuler)."
      };
    }
  }

  if (session.etape === 'ATTENTE_ADRESSE') {
    const produitChoisi = session.produit;
    const numeroClient = expediteur.split('@')[0];
    sessionsClients[expediteur] = { etape: 'MENU' };

    return {
      reponseClient:
        "🎉 *COMMANDE CONFIRMÉE !*\n\n" +
        `📦 *Article :* ${produitChoisi.nom}\n` +
        `💰 *Prix :* ${produitChoisi.prix}\n` +
        `📍 *Livraison :* ${texte}\n\n` +
        "Un conseiller va vous contacter très rapidement pour confirmer l'heure de passage. Merci pour votre confiance !\n\n" +
        "_Tapez *0* pour revenir au menu principal._",
      alerteVendeur:
        "🚨 *NOUVELLE COMMANDE REÇUE !*\n\n" +
        `📦 *Produit :* ${produitChoisi.nom}\n` +
        `💰 *Montant :* ${produitChoisi.prix}\n` +
        `📍 *Infos client :* ${texte}\n` +
        `📲 *Contacter en 1 clic :* https://wa.me{numeroClient}`
    };
  }

  return null;
}

async function demarrerBot() {
  const { state, saveCreds } = await useMultiFileAuthState('session_bot');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger)
    },
    browser: Browsers.ubuntu('Chrome'),
    printQRInTerminal: false,
    connectTimeoutMs: 60000,
    keepAliveIntervalMs: 10000,
    syncFullHistory: false
  });

  sockGlobal = sock;
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'open') {
      estConnecte = true;
      console.log('✅ BOT COMMERCIAL CONNECTÉ EN LIGNE !');
    } else if (connection === 'close') {
      estConnecte = false;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode !== 401) {
        setTimeout(() => demarrerBot(), 3000);
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const m = messages[0];
    if (!m.message || m.key.fromMe) return;

    const jid = m.key.remoteJid;
    if (jid.endsWith('@g.us')) return;

    const text = m.message.conversation || m.message.extendedTextMessage?.text || "";
    if (!text) return;

    const resultat = traiterMessageClient(jid, text);
    if (resultat && resultat.reponseClient) {
      await sock.sendMessage(jid, { text: resultat.reponseClient }, { quoted: m });
    }
    if (resultat && resultat.alerteVendeur && NUMERO_VENDEUR) {
      await sock.sendMessage(NUMERO_VENDEUR + '@s.whatsapp.net', { text: resultat.alerteVendeur });
    }
  });
}

app.get('/', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="fr">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Connexion Bot Commercial</title>
      <style>
        body { font-family: sans-serif; background: #0f172a; color: white; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
        .card { background: #1e293b; padding: 25px; border-radius: 12px; width: 90%; max-width: 400px; text-align: center; box-shadow: 0 4px 15px rgba(0,0,0,0.3); }
        input { width: 90%; padding: 12px; margin: 15px 0; border-radius: 8px; border: none; font-size: 16px; text-align: center; }
        button { background: #22c55e; color: white; border: none; padding: 12px 20px; border-radius: 8px; font-size: 16px; font-weight: bold; cursor: pointer; width: 100%; }
        .code-box { margin-top: 20px; font-size: 26px; font-weight: bold; letter-spacing: 3px; color: #38bdf8; background: #0f172a; padding: 15px; border-radius: 8px; }
      </style>
    </head>
    <body>
      <div class="card">
        <h2>🤖 Bot Commercial WhatsApp</h2>
        <p>${estConnecte ? '✅ Le bot est actuellement CONNECTÉ et actif !' : 'Entrez votre numéro WhatsApp avec indicatif (ex: 2250584573542)'}</p>
        ${!estConnecte ? `
          <input type="text" id="num" placeholder="2250584573542" />
          <button onclick="demanderCode()">Réclamer mon code de couplage</button>
          <div id="resultat"></div>
        ` : ''}
      </div>
      <script>
        async function demanderCode() {
          const num = document.getElementById('num').value.replace(/[^0-9]/g, '');
          const resDiv = document.getElementById('resultat');
          if (!num) return alert('Entrez un numéro valide');
          resDiv.innerHTML = '<p>⏳ Génération du code en cours...</p>';
          try {
            const req = await fetch('/code?numero=' + num);
            const data = await req.json();
            if (data.code) {
              resDiv.innerHTML = '<div class="code-box">' + data.code + '</div><p style="font-size:13px;margin-top:10px;">Copiez ce code et collez-le dans WhatsApp > Appareils connectés > Connecter avec le numéro.</p>';
            } else {
              resDiv.innerHTML = '<p style="color:#f87171;">Erreur : ' + data.erreur + '</p>';
            }
          } catch (e) {
            resDiv.innerHTML = '<p style="color:#f87171;">Erreur réseau.</p>';
          }
        }
      </script>
    </body>
    </html>
  `);
});

app.get('/code', async (req, res) => {
  const numero = (req.query.numero || '').replace(/[^0-9]/g, '');
  if (!numero) return res.json({ erreur: 'Numéro manquant' });
  if (!sockGlobal) return res.json({ erreur: 'Bot en cours de démarrage, réessayez dans 5 secondes.' });
  try {
    const code = await sockGlobal.requestPairingCode(numero);
    res.json({ code });
  } catch (err) {
    res.json({ erreur: err.message });
  }
});

app.listen(PORT, () => {
  console.log('Serveur web actif sur le port ' + PORT);
  demarrerBot();
});
