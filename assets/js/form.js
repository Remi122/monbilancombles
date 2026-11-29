/* Formulaire de bilan : une question par étape, validation, envoi vers le webhook Make. Sans dépendance. */
(function () {
  'use strict';

  var form = document.getElementById('bilan');
  if (!form) return;

  var config = window.MBC_CONFIG || {};
  var pas = Array.prototype.slice.call(form.querySelectorAll('.form__pas'));
  var segments = form.querySelectorAll('#form-segments i');
  var etape = document.getElementById('form-etape');
  var retour = document.getElementById('form-retour');
  var erreurEnvoi = document.getElementById('form-erreur');
  var boutonEnvoi = document.getElementById('form-envoyer');
  var choix = ['statut', 'logement', 'combles', 'annee'];
  var courant = 0;

  var regles = {
    code_postal: function () { return /^\d{5}$/.test(form.code_postal.value.trim()); },
    nom: function () { return form.nom.value.trim().length >= 3; },
    telephone: function () { return /^(0\d{9}|33\d{9})$/.test(chiffres(form.telephone.value)); },
    email: function () { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.value.trim()); }
  };
  choix.forEach(function (nom) { regles[nom] = function () { return !!valeur(nom); }; });

  function chiffres(v) { return v.replace(/[^\d]/g, ''); }

  function valeur(nom) {
    var coche = form.querySelector('input[name="' + nom + '"]:checked');
    return coche ? coche.value : '';
  }

  function marquer(champ, valide) {
    champ.classList.toggle('mbc-champ--erreur', !valide);
    var saisie = champ.querySelector('.mbc-champ__input');
    if (saisie) saisie.setAttribute('aria-invalid', valide ? 'false' : 'true');
  }

  function champsDe(index) {
    var bloc = pas[index];
    var liste = Array.prototype.slice.call(bloc.querySelectorAll('[data-champ]'));
    if (bloc.hasAttribute('data-champ')) liste.push(bloc);
    return liste;
  }

  function validerPas(index) {
    var premier = null;
    champsDe(index).forEach(function (champ) {
      var valide = regles[champ.getAttribute('data-champ')]();
      marquer(champ, valide);
      if (!valide && !premier) premier = champ.querySelector('input');
    });
    if (premier) premier.focus();
    return !premier;
  }

  /* Écran de résultat, juste avant les coordonnées : ce que les réponses permettent déjà de dire.
     La prime CEE et la TVA à 5,5 % ne concernent que les logements de plus de 2 ans : pour un logement
     plus récent, l'écran le dit au lieu d'annoncer une bonne nouvelle. Le bilan confirme le reste. */
  function eligible() { return valeur('annee') !== 'Moins de 2 ans'; }

  function remplirResultat(bloc) {
    var maison = valeur('logement') !== 'Appartement';
    var construit = maison ? 'construite' : 'construit';
    var age = { 'Avant 1975': 'd\'avant 1975', '1975 à 2000': construit + ' entre 1975 et 2000', 'Après 2000': construit + ' après 2000' }[valeur('annee')] || '';
    var combles = { 'Perdus': ' et des combles perdus', 'Aménagés': ' et des combles aménagés' }[valeur('combles')] || '';
    var precisions = [];
    var titre, texte;
    if (eligible()) {
      titre = 'Bonne nouvelle';
      texte = 'Avec ' + (maison ? 'une maison' : 'un appartement') + (age ? ' ' + age : '') + combles + ', vous pouvez prétendre à la prime CEE et à la TVA à 5,5 %.';
      precisions.push('Votre bilan confirmera les aides qui s\'appliquent et ce qui reste à votre charge.');
    } else {
      titre = 'Votre logement est récent';
      texte = 'La prime CEE et la TVA à 5,5 % concernent les logements de plus de 2 ans.';
      precisions.push('Votre bilan vous dira ce qui reste possible chez vous.');
    }
    if (!maison) precisions.push('En appartement, les travaux se décident le plus souvent avec la copropriété.');
    if (valeur('statut') === 'Locataire') precisions.push('Comme locataire, il vous faudra l\'accord de votre propriétaire.');
    bloc.classList.toggle('form__resultat--recent', !eligible());
    bloc.querySelector('use').setAttribute('href', eligible() ? '#i-coche' : '#i-alerte');
    document.getElementById('resultat-titre').textContent = titre;
    document.getElementById('resultat-texte').textContent = texte;
    document.getElementById('resultat-precision').textContent = precisions.join(' ');
  }

  function afficher(index, sansFocus) {
    courant = index;
    if (pas[index].getAttribute('data-etape') === 'resultat') remplirResultat(pas[index]);
    pas.forEach(function (p, i) { p.classList.toggle('est-actif', i === index); });
    segments.forEach(function (s, i) { s.classList.toggle('est-fait', i <= index); });
    etape.textContent = 'Étape ' + (index + 1) + ' sur ' + pas.length;
    retour.hidden = index === 0;
    if (sansFocus) return;
    var cible = pas[index].querySelector('input:checked') || pas[index].querySelector('input') || pas[index].querySelector('[data-suivant]');
    if (cible) cible.focus({ preventScroll: true });
  }

  /* Mesure : chaque étape franchie et chaque demande envoyée partent dans le dataLayer, sans aucune
     coordonnée en clair. Google Tag Manager ne les lit qu'après un clic sur « Accepter » dans le bandeau cookies. */
  window.dataLayer = window.dataLayer || [];
  var mesurees = {};

  function mesurer(evenement, details) {
    var d = { event: evenement };
    for (var cle in details) d[cle] = details[cle];
    window.dataLayer.push(d);
  }

  function departement() {
    var cp = form.code_postal.value.trim();
    if (!/^\d{5}$/.test(cp)) return '';
    return cp.slice(0, 2) === '97' ? cp.slice(0, 3) : cp.slice(0, 2);
  }

  /* Conversions améliorées Google Ads : l'e-mail et le téléphone sont hachés (SHA-256) ici, dans le
     navigateur. Seules ces empreintes vont dans le dataLayer, jamais les coordonnées en clair. Seule la
     balise de conversion Google Ads les lit (variable GTM « Données utilisateur - lead »). */
  function hacher(texte) {
    return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(texte)).then(function (b) {
      return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    });
  }

  function empreintes() {
    if (!window.crypto || !window.crypto.subtle || !window.TextEncoder) return Promise.reject(new Error('crypto'));
    var email = form.email.value.trim().toLowerCase();
    var parties = email.split('@');
    if (parties[1] === 'gmail.com' || parties[1] === 'googlemail.com') email = parties[0].replace(/\./g, '') + '@' + parties[1];
    var tel = chiffres(form.telephone.value);
    tel = tel.charAt(0) === '0' ? '+33' + tel.slice(1) : '+' + tel;
    return Promise.all([hacher(email), hacher(tel)]).then(function (h) {
      return { sha256_email_address: h[0], sha256_phone_number: h[1] };
    });
  }

  function mesurerPas(index) {
    if (mesurees[index]) return;
    mesurees[index] = true;
    if (index === 0) mesurer('formulaire_debut', {});
    var bloc = pas[index];
    var nom = bloc.getAttribute('data-champ') || bloc.getAttribute('data-etape') || bloc.querySelector('[data-champ]').getAttribute('data-champ');
    var reponse = choix.indexOf(nom) > -1 ? valeur(nom) : (nom === 'code_postal' ? departement() : (nom === 'resultat' ? (eligible() ? 'eligible' : 'logement_recent') : ''));
    mesurer('formulaire_etape', { etape_numero: index + 1, etape_nom: nom, reponse: reponse });
  }

  function suivant() {
    if (courant < pas.length - 1 && validerPas(courant)) {
      mesurerPas(courant);
      afficher(courant + 1);
    }
  }

  /* Un clic sur une réponse passe à la question suivante. Au clavier, les flèches
     choisissent et la touche Entrée valide, pour ne pas avancer par surprise. */
  form.addEventListener('click', function (e) {
    if (e.target.matches('input[type="radio"]') && e.detail > 0) {
      window.setTimeout(suivant, 180);
    } else if (e.target.closest('[data-suivant]')) {
      suivant();
    } else if (e.target.closest('#form-retour')) {
      afficher(courant - 1);
    }
  });

  form.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && courant < pas.length - 1) {
      e.preventDefault();
      suivant();
    }
  });

  /* Efface l'erreur d'un champ dès que la saisie redevient correcte. */
  function corriger(e) {
    var champ = e.target.closest('.mbc-champ[data-champ]');
    if (champ && champ.classList.contains('mbc-champ--erreur') && regles[champ.getAttribute('data-champ')]()) marquer(champ, true);
  }
  form.addEventListener('input', corriger);
  form.addEventListener('change', corriger);

  function donnees() {
    var d = {};
    choix.forEach(function (nom) { d[nom] = valeur(nom); });
    d.code_postal = form.code_postal.value.trim();
    d.nom = form.nom.value.trim();
    d.telephone = chiffres(form.telephone.value);
    d.email = form.email.value.trim();
    d.consentement = 'oui'; /* accord donné en cliquant sur « Recevoir mon bilan » ; la phrase qui le dit est juste sous le bouton */
    d.date = new Date().toISOString();
    d.page = window.location.origin + window.location.pathname;
    var q = new URLSearchParams(window.location.search);
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'].forEach(function (cle) {
      if (q.get(cle)) d[cle] = q.get(cle);
    });
    return d;
  }

  /* Envoi en champs de formulaire classiques : Make les lit tels quels, et le navigateur
     n'a pas besoin d'autorisation particulière du serveur pour ce type d'envoi. */
  function envoyer(url, d) {
    var corps = new URLSearchParams(d);
    return fetch(url, { method: 'POST', body: corps }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
    }, function () {
      return fetch(url, { method: 'POST', body: corps, mode: 'no-cors' });
    });
  }

  function signalerErreur(texte) {
    erreurEnvoi.textContent = texte;
    erreurEnvoi.classList.add('est-visible');
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    erreurEnvoi.classList.remove('est-visible');
    if (courant < pas.length - 1) { suivant(); return; }
    if (!validerPas(courant)) return;
    if (form.site_web.value) return; /* champ piège rempli : c'est un robot */

    if (!config.webhookUrl) {
      signalerErreur('Le formulaire n\'est pas encore ouvert : votre demande n\'a pas été envoyée. Revenez dans quelques jours.');
      return;
    }

    boutonEnvoi.disabled = true;
    envoyer(config.webhookUrl, donnees()).then(function () {
      var lead = { statut: valeur('statut'), logement: valeur('logement'), combles: valeur('combles'), annee: valeur('annee'), departement: departement() };
      empreintes().then(function (u) {
        lead.donnees_lead = u;
        mesurer('generate_lead', lead);
      }, function () {
        mesurer('generate_lead', lead);
      });
      document.getElementById('form-corps').hidden = true;
      var merci = document.getElementById('form-merci');
      merci.classList.add('est-visible');
      merci.focus();
    }).catch(function () {
      mesurer('formulaire_erreur', { erreur: 'envoi' });
      boutonEnvoi.disabled = false;
      signalerErreur('L\'envoi n\'a pas fonctionné. Vérifiez votre connexion puis réessayez.');
    });
  });

  afficher(0, true);
})();
