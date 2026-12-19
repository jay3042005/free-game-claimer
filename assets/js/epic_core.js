// SPDX-License-Identifier: GPL-3.0-or-later
// Bundled with esbuild, unchanged, from spin311/epic-free-games-claim (commit 75e32ba):
// utils/epicLabels.ts, epicPageState.ts, epicOrderTotal.ts, epicPurchaseDone.ts and helpers.ts. GPL-3.0.
var FGCEPIC = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // entry.ts
  var entry_exports = {};
  __export(entry_exports, {
    BUILT_IN_EPIC_LABELS: () => BUILT_IN_EPIC_LABELS,
    checkoutDocuments: () => checkoutDocuments,
    containsPhrase: () => containsPhrase,
    countEpicOwnedButtons: () => countEpicOwnedButtons,
    describeEpicPage: () => describeEpicPage,
    findDeviceNotSupportedContinue: () => findDeviceNotSupportedContinue,
    hasLabel: () => hasLabel,
    hasPaidOrderButton: () => hasPaidOrderButton,
    isCaptchaShown: () => isCaptchaShown,
    isCheckoutDrawn: () => isCheckoutDrawn,
    isEpicPageSettled: () => isEpicPageSettled,
    isEpicUserCheck: () => isEpicUserCheck,
    isStillFreeOrder: () => isStillFreeOrder,
    readEpicPageContent: () => readEpicPageContent,
    readEpicPurchaseDone: () => readEpicPurchaseDone,
    readOrder: () => readOrder
  });

  // ../../../../tmp/src2/epic-free-games-claim/wxt-dev-wxt/entrypoints/utils/epicLabels.ts
  function normalizeEpicLabel(text) {
    return text.replace(/\s+/g, " ").trim().toLowerCase();
  }
  function labelSet(labels) {
    return new Set(labels.map(normalizeEpicLabel));
  }
  function phraseList(phrases) {
    return phrases.map(normalizeEpicLabel);
  }
  function hasLabel(labels, text) {
    const normalized = normalizeEpicLabel(text);
    if (labels.has(normalized)) return true;
    for (const label of labels) {
      const placeholder = label.indexOf("{");
      if (placeholder > 0 && normalized.startsWith(label.slice(0, placeholder))) return true;
    }
    return false;
  }
  function containsPhrase(phrases, text) {
    const normalized = normalizeEpicLabel(text);
    return phrases.some((phrase) => normalized.includes(phrase));
  }
  var PAID_ORDER_PATTERN = /^(?:place (?:your )?order|complete order|pay(?: now| .*\d)?|(?:complete |confirm )?purchase)$/;
  function isPaidOrderLabel(labels, text) {
    return hasLabel(labels.paidOrder, text) || PAID_ORDER_PATTERN.test(normalizeEpicLabel(text));
  }
  var BUILT_IN_EPIC_LABELS = {
    get: labelSet([
      "Get",
      "\u0627\u0642\u062A\u0646\u0627\u0621",
      "Holen",
      "Obtener",
      "Obtenir",
      "Ottieni",
      "\u5165\u624B",
      "\uBC1B\uAE30",
      "Zdob\u0105d\u017A",
      "Obter",
      "\u041F\u043E\u043B\u0443\u0447\u0438\u0442\u044C",
      "\u0E14\u0E32\u0E27\u0E19\u0E4C\u0E42\u0E2B\u0E25\u0E14",
      "Al",
      "\u83B7\u53D6",
      "\u7372\u53D6"
    ]),
    owned: labelSet([
      "In Library",
      "\u0641\u064A \u0627\u0644\u0645\u0643\u062A\u0628\u0629",
      "In der Bibliothek",
      "In Bibliothek",
      "En la biblioteca",
      "En biblioteca",
      "Dans la biblioth\xE8que",
      "Nella libreria",
      "\u30E9\u30A4\u30D6\u30E9\u30EA\u306B\u6240\u6709",
      "\uB77C\uC774\uBE0C\uB7EC\uB9AC\uC5D0 \uC788\uC74C",
      "W bibliotece",
      "Na Biblioteca",
      "\u0412 \u0431\u0438\u0431\u043B\u0438\u043E\u0442\u0435\u043A\u0435",
      "\u0E43\u0E19\u0E44\u0E25\u0E1A\u0E23\u0E32\u0E23\u0E35",
      "K\xFCt\xFCphanede",
      "\u5DF2\u5728\u5E93\u4E2D",
      "\u5728\u6536\u85CF\u5EAB\u4E2D"
    ]),
    loading: labelSet([
      "Loading",
      "\u062C\u0627\u0631\u064D \u0627\u0644\u062A\u062D\u0645\u064A\u0644",
      "Wird geladen",
      "Cargando",
      "Chargement",
      "Caricamento in corso",
      "\u30ED\u30FC\u30C9\u4E2D",
      "\uBD88\uB7EC\uC624\uB294 \uC911",
      "\u0141adowanie",
      "Carregando",
      "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430",
      "\u0E01\u0E33\u0E25\u0E31\u0E07\u0E42\u0E2B\u0E25\u0E14",
      "Y\xFCkleniyor",
      "\u6B63\u5728\u8F7D\u5165",
      "\u6B63\u5728\u8F09\u5165"
    ]),
    buyNow: labelSet([
      "Buy Now",
      "\u0627\u0634\u062A\u0631\u0650 \u0627\u0644\u0622\u0646",
      "Jetzt kaufen",
      "Comprar ahora",
      "C\xF3mpralo ya",
      "Acheter",
      "Compra ora",
      "\u4ECA\u3059\u3050\u8CFC\u5165",
      "\uC9C0\uAE08 \uAD6C\uB9E4",
      "Kup teraz",
      "Compre agora",
      "\u041A\u0443\u043F\u0438\u0442\u044C \u0441\u0435\u0439\u0447\u0430\u0441",
      "\u0E0B\u0E37\u0E49\u0E2D\u0E40\u0E25\u0E22\u0E15\u0E2D\u0E19\u0E19\u0E35\u0E49",
      "Hemen Kap",
      "\u7ACB\u5373\u8D2D\u4E70",
      "\u7ACB\u5373\u8CFC\u8CB7"
    ]),
    deviceNotSupported: phraseList([
      "not supported",
      "not compatible",
      "\u0627\u0644\u062C\u0647\u0627\u0632 \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645",
      "\u0647\u0630\u0627 \u0627\u0644\u0645\u0646\u062A\u062C \u063A\u064A\u0631 \u0645\u062A\u0648\u0627\u0641\u0642 \u0645\u0639 \u062C\u0647\u0627\u0632\u0643 \u0627\u0644\u062D\u0627\u0644\u064A",
      "Ger\xE4t wird nicht unterst\xFCtzt",
      "Dieses Produkt ist mit deinem aktuellen Ger\xE4t nicht kompatibel",
      "Dispositivo no compatible",
      "Este producto no es compatible con tu dispositivo actual",
      "Appareil non compatible",
      "Ce produit n'est pas compatible avec votre appareil",
      "Dispositivo non supportato",
      "Questo prodotto non \xE8 compatibile col dispositivo che stai utilizzando",
      "\u30C7\u30D0\u30A4\u30B9\u306F\u30B5\u30DD\u30FC\u30C8\u3055\u308C\u3066\u3044\u307E\u305B\u3093",
      "\u3053\u306E\u88FD\u54C1\u306F\u3054\u5229\u7528\u306E\u30C7\u30D0\u30A4\u30B9\u306B\u5BFE\u5FDC\u3057\u3066\u3044\u307E\u305B\u3093",
      "\uC9C0\uC6D0\uB418\uC9C0 \uC54A\uB294 \uAE30\uAE30",
      "\uC774 \uC81C\uD488\uC740 \uD574\uB2F9 \uAE30\uAE30\uC640 \uD638\uD658\uB418\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4",
      "Urz\u0105dzenie nie jest obs\u0142ugiwane",
      "Ten produkt nie jest kompatybilny z u\u017Cywanym przez Ciebie urz\u0105dzeniem",
      "Dispositivo incompat\xEDvel",
      "Este produto n\xE3o \xE9 compat\xEDvel com seu dispositivo atual",
      "\u0423\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u043E \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442\u0441\u044F",
      "\u042D\u0442\u043E\u0442 \u043F\u0440\u043E\u0434\u0443\u043A\u0442 \u043D\u0435\u0441\u043E\u0432\u043C\u0435\u0441\u0442\u0438\u043C \u0441 \u0432\u0430\u0448\u0438\u043C \u0442\u0435\u043A\u0443\u0449\u0438\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u043E\u043C",
      "\u0E2D\u0E38\u0E1B\u0E01\u0E23\u0E13\u0E4C\u0E44\u0E21\u0E48\u0E23\u0E2D\u0E07\u0E23\u0E31\u0E1A",
      "\u0E2D\u0E38\u0E1B\u0E01\u0E23\u0E13\u0E4C\u0E1B\u0E31\u0E08\u0E08\u0E38\u0E1A\u0E31\u0E19\u0E02\u0E2D\u0E07\u0E04\u0E38\u0E13\u0E44\u0E21\u0E48\u0E23\u0E2D\u0E07\u0E23\u0E31\u0E1A\u0E1C\u0E25\u0E34\u0E15\u0E20\u0E31\u0E13\u0E11\u0E4C\u0E19\u0E35\u0E49",
      "Cihaz desteklenmiyor",
      "Bu \xFCr\xFCn mevcut cihaz\u0131nla uyumlu de\u011Fil",
      "\u8BBE\u5907\u4E0D\u53D7\u652F\u6301",
      "\u6B64\u4EA7\u54C1\u4E0E\u60A8\u5F53\u524D\u7684\u8BBE\u5907\u4E0D\u517C\u5BB9",
      "\u88DD\u7F6E\u4E0D\u652F\u63F4",
      "\u6B64\u7522\u54C1\u8207\u4F60\u76EE\u524D\u7684\u88DD\u7F6E\u4E0D\u76F8\u5BB9"
    ]),
    continueLabel: labelSet([
      "Continue",
      "\u0645\u062A\u0627\u0628\u0639\u0629",
      "Weiter",
      "Continuar",
      "Continuer",
      "Continua",
      "\u7D9A\u3051\u308B",
      "\uACC4\uC18D",
      "Kontynuuj",
      "\u041F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C",
      "\u0E14\u0E33\u0E40\u0E19\u0E34\u0E19\u0E01\u0E32\u0E23\u0E15\u0E48\u0E2D",
      "Devam Et",
      "\u7EE7\u7EED",
      "\u7E7C\u7E8C"
    ]),
    freeOrder: labelSet([
      "Add to Library",
      "\u0623\u0636\u0641 \u0625\u0644\u0649 \u0627\u0644\u0645\u0643\u062A\u0628\u0629",
      "Zur Bibliothek hinzuf\xFCgen",
      "A\xF1adir a la biblioteca",
      "Agregar a la biblioteca",
      "Ajouter \xE0 la biblioth\xE8que",
      "Aggiungi alla libreria",
      "\u30E9\u30A4\u30D6\u30E9\u30EA\u306B\u8FFD\u52A0",
      "\uB77C\uC774\uBE0C\uB7EC\uB9AC\uC5D0 \uCD94\uAC00",
      "Dodaj do biblioteki",
      "Adicionar \xE0 Biblioteca",
      "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0432 \u0431\u0438\u0431\u043B\u0438\u043E\u0442\u0435\u043A\u0443",
      "\u0E40\u0E1E\u0E34\u0E48\u0E21\u0E44\u0E1B\u0E22\u0E31\u0E07\u0E44\u0E25\u0E1A\u0E23\u0E32\u0E23\u0E35",
      "K\xFCt\xFCphaneye Ekle",
      "\u6DFB\u52A0\u5230\u5E93",
      "\u65B0\u589E\u81F3\u6536\u85CF\u5EAB"
    ]),
    paidOrder: labelSet([
      "place order",
      "place your order",
      "complete order",
      "pay now",
      "purchase",
      "complete purchase",
      "confirm purchase"
    ]),
    consent: labelSet(["i accept"]),
    total: labelSet(["total", "order total", "total:", "order total:"]),
    done: phraseList(["thanks for your order", "it's all yours", "it\u2019s all yours", "has been added to your library"]),
    regionGate: phraseList([
      "unavailable in your platform or region",
      "unavailable in your region",
      "\u0647\u0630\u0627 \u0627\u0644\u0645\u062D\u062A\u0648\u0649 \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u062D\u0627\u0644\u064A\u064B\u0627 \u0644\u0645\u0646\u0635\u062A\u0643 \u0623\u0648 \u0641\u064A \u0645\u0646\u0637\u0642\u062A\u0643",
      "Dieser Inhalt ist f\xFCr deine Plattform oder in deiner Region derzeit nicht verf\xFCgbar",
      "Este contenido no se encuentra actualmente disponible en tu plataforma o regi\xF3n",
      "Este contenido no est\xE1 disponible actualmente en tu plataforma o regi\xF3n",
      "Ce contenu est actuellement indisponible sur votre plateforme ou dans votre r\xE9gion",
      "Questo contenuto non \xE8 attualmente disponibile sulla tua piattaforma o nella tua regione",
      "\u3053\u306E\u30B3\u30F3\u30C6\u30F3\u30C4\u306F\u304A\u5BA2\u69D8\u306E\u30D7\u30E9\u30C3\u30C8\u30D5\u30A9\u30FC\u30E0\u307E\u305F\u306F\u5730\u57DF\u3067\u306F\u73FE\u5728\u3054\u5229\u7528\u306B\u306A\u308C\u307E\u305B\u3093",
      "\uBCF8 \uAC8C\uC784\uC758 \uB300\uD55C\uBBFC\uAD6D \uCD9C\uC2DC \uC808\uCC28\uB97C \uD655\uC778 \uB610\uB294 \uC900\uBE44 \uC911\uC785\uB2C8\uB2E4",
      "Produkt jest obecnie niedost\u0119pny na Twojej platformie lub w Twoim regionie",
      "Este conte\xFAdo est\xE1 indispon\xEDvel no momento em sua plataforma ou regi\xE3o",
      "\u042D\u0442\u043E\u0442 \u043A\u043E\u043D\u0442\u0435\u043D\u0442 \u0432 \u043D\u0430\u0441\u0442\u043E\u044F\u0449\u0435\u0435 \u0432\u0440\u0435\u043C\u044F \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u043D\u0430 \u0432\u0430\u0448\u0435\u0439 \u043F\u043B\u0430\u0442\u0444\u043E\u0440\u043C\u0435 \u0438\u043B\u0438 \u0432 \u0432\u0430\u0448\u0435\u043C \u0440\u0435\u0433\u0438\u043E\u043D\u0435",
      "\u0E02\u0E13\u0E30\u0E19\u0E35\u0E49\u0E40\u0E19\u0E37\u0E49\u0E2D\u0E2B\u0E32\u0E19\u0E35\u0E49\u0E44\u0E21\u0E48\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E2B\u0E49\u0E1A\u0E23\u0E34\u0E01\u0E32\u0E23\u0E1A\u0E19\u0E41\u0E1E\u0E25\u0E15\u0E1F\u0E2D\u0E23\u0E4C\u0E21\u0E2B\u0E23\u0E37\u0E2D\u0E43\u0E19\u0E20\u0E39\u0E21\u0E34\u0E20\u0E32\u0E04\u0E02\u0E2D\u0E07\u0E04\u0E38\u0E13",
      "Bu i\xE7erik \u015Fu anda platformunda veya b\xF6lgende mevcut de\u011Fil",
      "\u5F53\u524D\u5728\u60A8\u6240\u5728\u5E73\u53F0\u6216\u5730\u533A\u4E0D\u53EF\u7528",
      "\u6B64\u5167\u5BB9\u76EE\u524D\u4E26\u672A\u5728\u4F60\u6240\u4F7F\u7528\u7684\u5E73\u53F0\u6216\u4F60\u6240\u5728\u7684\u5730\u5340\u4E2D\u958B\u653E"
    ]),
    // Whole messages: the region message starts with the same words in some languages.
    errorGate: labelSet([
      "This content is currently unavailable.",
      "\u0647\u0630\u0627 \u0627\u0644\u0645\u062D\u062A\u0648\u0649 \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631 \u062D\u0627\u0644\u064A\u064B\u0627.",
      "Dieser Inhalt ist derzeit nicht verf\xFCgbar.",
      "Este contenido no se encuentra actualmente disponible.",
      "Este contenido no est\xE1 disponible en este momento.",
      "Ce contenu est actuellement indisponible.",
      "Questo contenuto non \xE8 attualmente disponibile.",
      "\u3053\u306E\u30B3\u30F3\u30C6\u30F3\u30C4\u306F\u73FE\u5728\u3054\u5229\u7528\u306B\u306A\u308C\u307E\u305B\u3093\u3002",
      "\uC774 \uCF58\uD150\uCE20\uB294 \uD604\uC7AC \uC774\uC6A9\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.",
      "Zawarto\u015B\u0107 jest obecnie niedost\u0119pna.",
      "Este conte\xFAdo est\xE1 indispon\xEDvel no momento.",
      "\u042D\u0442\u043E\u0442 \u043A\u043E\u043D\u0442\u0435\u043D\u0442 \u0432 \u043D\u0430\u0441\u0442\u043E\u044F\u0449\u0435\u0435 \u0432\u0440\u0435\u043C\u044F \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.",
      "\u0E40\u0E19\u0E37\u0E49\u0E2D\u0E2B\u0E32\u0E19\u0E35\u0E49\u0E44\u0E21\u0E48\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E43\u0E19\u0E02\u0E13\u0E30\u0E19\u0E35\u0E49",
      "Bu i\xE7erik \u015Fu anda mevcut de\u011Fil.",
      "\u6B64\u5185\u5BB9\u5F53\u524D\u4E0D\u53EF\u7528\u3002",
      "\u6B64\u5167\u5BB9\u76EE\u524D\u7121\u6CD5\u4F7F\u7528\u3002"
    ]),
    fromPage: false
  };

  // ../../../../tmp/src2/epic-free-games-claim/wxt-dev-wxt/entrypoints/utils/helpers.ts
  var EPIC_BUY_BUTTON_SELECTOR = '[data-testid="purchase-cta-button"], button[class*="_sidebarBuyButton_"]';
  function findEpicBuyButtonsByLabel(root, labels) {
    const buttons = Array.from(root.querySelectorAll(EPIC_BUY_BUTTON_SELECTOR));
    return buttons.filter((btn) => hasLabel(labels, btn.textContent ?? ""));
  }
  function findEpicGetButton(root, labels) {
    return findEpicBuyButtonsByLabel(root, labels.get)[0] ?? null;
  }
  function isEpicGameOwned(root, labels) {
    return findEpicBuyButtonsByLabel(root, labels.owned).length > 0;
  }
  function countEpicOwnedButtons(root, labels) {
    return findEpicBuyButtonsByLabel(root, labels.owned).length;
  }
  function isCaptchaShown(root) {
    return Array.from(root.querySelectorAll('iframe[src*="hcaptcha.com"]')).some((frame) => {
      const rect = frame.getBoundingClientRect();
      const view = frame.ownerDocument.defaultView;
      const isHidden = view?.getComputedStyle(frame).visibility === "hidden";
      return rect.width > 0 && rect.height > 0 && !isHidden;
    });
  }
  function findDeviceNotSupportedContinue(root, labels) {
    const dialogs = Array.from(root.querySelectorAll('[role="dialog"]'));
    for (const dialog of dialogs) {
      if (!containsPhrase(labels.deviceNotSupported, dialog.textContent ?? "")) continue;
      const buttons = Array.from(dialog.querySelectorAll("button"));
      const button = buttons.find((btn) => hasLabel(labels.continueLabel, btn.textContent ?? ""));
      if (button) return button;
    }
    return null;
  }

  // ../../../../tmp/src2/epic-free-games-claim/wxt-dev-wxt/entrypoints/utils/diagnosticText.ts
  function scrubText(text, maxLength) {
    const plain = text.replace(/\S+@\S+/g, "\u2026").replace(/\S*:\/\/\S*|\S+\.[a-z]{2,}\/\S*/gi, "\u2026").replace(/\s+/g, " ").trim();
    return plain.length > maxLength ? `${plain.slice(0, maxLength - 1)}\u2026` : plain;
  }

  // ../../../../tmp/src2/epic-free-games-claim/wxt-dev-wxt/entrypoints/utils/health.ts
  var HEALTH_KEYS = {
    ["Epic Games" /* Epic */]: "epicHealth",
    ["Steam" /* Steam */]: "steamHealth",
    ["GOG" /* GOG */]: "gogHealth",
    ["IndieGala" /* IndieGala */]: "indieGalaHealth",
    ["Prime Gaming" /* PrimeGaming */]: "primeGamingHealth"
  };
  var NETWORK_PROBLEM_GRACE_MS = 20 * 60 * 60 * 1e3;
  var MISSING_BUTTON_GRACE_MS = 2 * 60 * 60 * 1e3;
  var MISSING_BUTTON_STREAK_MS = 72 * 60 * 60 * 1e3;

  // ../../../../tmp/src2/epic-free-games-claim/wxt-dev-wxt/entrypoints/utils/epicCheckoutTrace.ts
  var PRICE = /[\p{Sc}\p{Nd}][\p{Sc}\p{Nd}.,'’٫٬\s]*/gu;
  function withoutPrice(label) {
    return label.replace(PRICE, " ").replace(/\s+/g, " ").trim();
  }

  // ../../../../tmp/src2/epic-free-games-claim/wxt-dev-wxt/entrypoints/utils/loginState.ts
  var LOGIN_STATE_KEYS = {
    ["Epic Games" /* Epic */]: "epicLoggedIn",
    ["Steam" /* Steam */]: "steamLoggedIn",
    ["GOG" /* GOG */]: "gogLoggedIn",
    ["IndieGala" /* IndieGala */]: "indieGalaLoggedIn",
    ["Prime Gaming" /* PrimeGaming */]: "primeGamingLoggedIn"
  };

  // ../../../../tmp/src2/epic-free-games-claim/wxt-dev-wxt/entrypoints/utils/epicPageState.ts
  var BUY_BUTTON_SELECTOR = 'button[class*="_sidebarBuyButton_"], [data-testid="purchase-cta-button"]';
  var CONTENT_GATE_SELECTOR = 'section[data-testid="content-gate"]';
  var GATE_LOADING_SELECTOR = '[data-testid="content-gate-loading"]';
  var SECURITY_CHECK_SELECTOR = ".cf_challenge_container, #challenge-form, #challenge-running";
  var SECURITY_CHECK_TITLE = /^just a moment/i;
  var PURCHASE_AREA_SELECTOR = 'section[class*="_sidebar_"]';
  var MAX_TEXT_LENGTH = 80;
  var MIN_HEADING_LENGTH = 12;
  var MAX_PURCHASE_LABELS = 4;
  var MAX_PURCHASE_LABEL_LENGTH = 30;
  function readEpicPageContent(doc, labels) {
    if (isSecurityCheck(doc)) return { kind: "securityCheck" };
    const gate = doc.querySelector(CONTENT_GATE_SELECTOR);
    if (gate) return readGate(gate, labels);
    if (doc.querySelector(GATE_LOADING_SELECTOR)) return { kind: "loading" };
    const button = findEpicGetButton(doc, labels);
    if (button) return { kind: "get", button };
    if (isEpicGameOwned(doc, labels)) return { kind: "owned" };
    const label = buyButtonLabel(doc);
    if (label === null) return { kind: "unknown" };
    if (hasLabel(labels.loading, label)) return { kind: "loading" };
    return hasLabel(labels.buyNow, label) ? { kind: "priced", label } : { kind: "otherButton", label };
  }
  function isEpicPageSettled(state) {
    return state.kind === "get" || state.kind === "owned" || state.kind === "signedOut" || state.kind === "unavailable" || state.kind === "pageError" || state.kind === "notFound" || isEpicUserCheck(state);
  }
  function isEpicUserCheck(state) {
    return state.kind === "gate" || state.kind === "securityCheck";
  }
  function describeEpicPage(state, doc) {
    switch (state.kind) {
      case "get":
        return '"Get" button';
      case "owned":
        return '"In Library"';
      case "signedOut":
        return "signed out of the store";
      case "gate":
        return `Epic gate "${state.heading}"`;
      case "unavailable":
        return "not available in this region or platform";
      case "pageError":
        return `Epic's "content unavailable" page`;
      case "notFound":
        return `no product page, at ${pageAddress(doc)}`;
      case "securityCheck":
        return "Cloudflare security check";
      case "loading":
        return "still loading";
      case "priced":
        return `buy button "${state.label}": sold, not free`;
      case "otherButton":
        return `buy button "${state.label}"${pageLanguageNote(doc)}`;
      case "unknown":
        return `no buy button; page "${clean(doc.title)}" at ${pageAddress(doc)}; purchase area: ${describePurchaseArea(doc)}`;
    }
  }
  function describePurchaseArea(doc) {
    const area = doc.querySelector(PURCHASE_AREA_SELECTOR);
    if (!area) return "none";
    const labels = Array.from(area.querySelectorAll("button")).map((button) => scrubText(withoutPrice(button.getAttribute("aria-label") || button.textContent || ""), MAX_PURCHASE_LABEL_LENGTH)).filter((label) => label.length > 0).slice(0, MAX_PURCHASE_LABELS);
    return labels.length ? labels.map((label) => `"${label}"`).join(", ") : "no buttons";
  }
  function isSecurityCheck(doc) {
    return SECURITY_CHECK_TITLE.test(doc.title.trim()) || doc.querySelector(SECURITY_CHECK_SELECTOR) !== null;
  }
  function readGate(gate, labels) {
    if (isRegionGate(gate, labels)) return { kind: "unavailable" };
    if (isErrorGate(gate, labels)) return { kind: "pageError" };
    return { kind: "gate", heading: gateHeading(gate) };
  }
  function isRegionGate(gate, labels) {
    return containsPhrase(labels.regionGate, `${gate.getAttribute("aria-label") ?? ""} ${gate.textContent ?? ""}`);
  }
  function isErrorGate(gate, labels) {
    return [gate.getAttribute("aria-label") ?? "", ...leafTexts(gate)].some((text) => hasLabel(labels.errorGate, text));
  }
  function gateHeading(gate) {
    const title = (gate.getAttribute("aria-label") ?? "").trim();
    const heading = leafTexts(gate).find((text) => text !== title && text.length >= MIN_HEADING_LENGTH);
    return clean(heading ?? "");
  }
  function leafTexts(root) {
    return Array.from(root.querySelectorAll("*")).filter((element) => element.children.length === 0).map((element) => (element.textContent ?? "").replace(/\s+/g, " ").trim()).filter((text) => text.length > 0);
  }
  function buyButtonLabel(doc) {
    const button = doc.querySelector(BUY_BUTTON_SELECTOR);
    return button ? clean(button.textContent ?? "") : null;
  }
  function pageLanguageNote(doc) {
    const lang = clean(doc.documentElement?.lang ?? "");
    return lang && !/^en\b/i.test(lang) ? `, page in ${lang}` : "";
  }
  function pageAddress(doc) {
    const location = doc.location;
    return location ? `${location.host}${location.pathname}` : "unknown address";
  }
  function clean(text) {
    return scrubText(text, MAX_TEXT_LENGTH);
  }

  // ../../../../tmp/src2/epic-free-games-claim/wxt-dev-wxt/entrypoints/utils/epicOrderTotal.ts
  var FREE_WORD = /^free$/i;
  var AMOUNT = /\d+(?:[.,'’ ]\d+)*/g;
  var MAX_ROW_DEPTH = 3;
  var MAX_TEXT_LENGTH2 = 30;
  var NOT_RENDERED = /* @__PURE__ */ new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT"]);
  var NO_READING = { total: null, text: "" };
  var SIGN_BEFORE = /\p{Lu}{0,3}\p{Sc}+[\s\p{Cf}]*$/u;
  var SIGN_AFTER = /^[\s\p{Cf}]*\p{Sc}+/u;
  var CODE_BEFORE = /\b(\p{Lu}{3})[\s\p{Cf}]+$/u;
  var CODE_AFTER = /^[\s\p{Cf}]+(\p{Lu}{3})\b/u;
  var CENTS = /[.,]\d{2}$/;
  var BARE_AMOUNT = /^\d+(?:[.,'’ ]\d+)*$/;
  function parseOrderTotal(text) {
    const shown = normalize(text ?? "");
    if (FREE_WORD.test(shown)) return "free";
    const amounts = shown.match(AMOUNT) ?? [];
    if (amounts.length !== 1) return null;
    return /^0+$/.test(amounts[0].replace(/\D/g, "")) ? "free" : "paid";
  }
  var CHECKOUT_PATH = /^\/(?:[a-z]{2}(?:-[A-Za-z]{2,4})?\/)?(?:checkout|purchase)(?:\/|$)/;
  function isCheckoutPath(pathname) {
    return CHECKOUT_PATH.test(pathname);
  }
  function checkoutDocuments(roots, top) {
    const frames = roots.filter((root) => root !== top && isLoadedPage(root));
    const atCheckoutPath = frames.filter((frame) => isCheckoutPath(frame.location?.pathname ?? ""));
    return atCheckoutPath.length > 0 ? atCheckoutPath : frames;
  }
  function isLoadedPage(doc) {
    const protocol = doc.location?.protocol;
    return protocol === "https:" || protocol === "http:";
  }
  function readOrder(checkout, labels) {
    const paidLabel = paidButtonLabel(checkout, labels);
    const paidTotal = paidTotalText(checkout, labels);
    if (paidLabel !== null || paidTotal !== null) return { kind: "notYet", paidLabel, paidTotal };
    const button = buttonsIn(checkout).find((candidate) => !candidate.disabled && hasLabel(labels.freeOrder, buttonLabel(candidate)));
    return button ? { kind: "free", button } : { kind: "notYet", paidLabel: null, paidTotal: null };
  }
  function isStillFreeOrder(checkout, button, labels) {
    return button.isConnected && !button.disabled && checkout.includes(button.ownerDocument) && hasLabel(labels.freeOrder, buttonLabel(button)) && readOrder(checkout, labels).kind === "free";
  }
  function hasPaidOrderButton(checkout, labels) {
    return paidButtonLabel(checkout, labels) !== null;
  }
  function isCheckoutDrawn(checkout) {
    return buttonsIn(checkout).some((button) => !button.hasAttribute("aria-haspopup") && normalize(button.textContent ?? "") !== "");
  }
  function buttonsIn(checkout) {
    return checkout.flatMap((doc) => Array.from(doc.querySelectorAll("button")));
  }
  function paidButtonLabel(checkout, labels) {
    const button = buttonsIn(checkout).find((candidate) => isPaidOrderLabel(labels, buttonLabel(candidate)));
    return button ? scrubText(normalize(button.textContent ?? ""), MAX_TEXT_LENGTH2) : null;
  }
  function paidTotalText(checkout, labels) {
    const rows = checkout.flatMap((doc) => totalLabels(doc, labels.total).map(readTotalRow));
    return rows.find((row) => row.total === "paid")?.text ?? null;
  }
  function buttonLabel(button) {
    return normalize(button.textContent ?? "").toLowerCase();
  }
  function totalLabels(doc, labelSet2) {
    return Array.from(doc.body?.querySelectorAll("*") ?? []).filter((element) => element.children.length === 0 && !NOT_RENDERED.has(element.tagName)).filter((element) => hasLabel(labelSet2, normalize(element.textContent ?? "")));
  }
  function readTotalRow(label) {
    const labelText = normalize(label.textContent ?? "");
    let row = label.parentElement;
    for (let depth = 0; row && depth < MAX_ROW_DEPTH; depth++, row = row.parentElement) {
      const rest = normalize(renderedText(row).replace(labelText, ""));
      if (!rest && row.children.length <= 1) continue;
      return isLonePrice(rest) ? { total: parseOrderTotal(rest), text: scrubText(rest, MAX_TEXT_LENGTH2) } : NO_READING;
    }
    return NO_READING;
  }
  function isLonePrice(text) {
    if (FREE_WORD.test(text) || BARE_AMOUNT.test(text)) return true;
    const prices = pricesIn(text);
    return prices.length === 1 && prices[0] === text;
  }
  function pricesIn(line) {
    if (FREE_WORD.test(line)) return ["Free"];
    return Array.from(line.matchAll(AMOUNT)).flatMap((match) => {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      const lead = currencyMark(line.slice(0, start).match(SIGN_BEFORE), line.slice(0, start).match(CODE_BEFORE));
      const trail = currencyMark(line.slice(end).match(SIGN_AFTER), line.slice(end).match(CODE_AFTER));
      if (!lead && !trail && !CENTS.test(match[0])) return [];
      return [line.slice(start - lead.length, end + trail.length).trim()];
    });
  }
  var currencyCodes = null;
  function currencyMark(sign, code) {
    if (sign) return sign[0];
    currencyCodes ?? (currencyCodes = new Set(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : []));
    return code && currencyCodes.has(code[1]) ? code[0] : "";
  }
  function renderedText(element) {
    const doc = element.ownerDocument;
    const walker = doc.createTreeWalker(
      element,
      4
      /* NodeFilter.SHOW_TEXT */
    );
    const lines = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (NOT_RENDERED.has(node.parentElement?.tagName ?? "")) continue;
      const text = node.textContent ?? "";
      if (lines.length > 0 && followsText(node)) lines[lines.length - 1] += text;
      else lines.push(text);
    }
    return lines.join("\n");
  }
  function followsText(node) {
    let previous = node.previousSibling;
    while (previous?.nodeType === 8) previous = previous.previousSibling;
    return previous?.nodeType === 3;
  }
  function normalize(text) {
    return text.replace(/\s+/g, " ").trim();
  }

  // ../../../../tmp/src2/epic-free-games-claim/wxt-dev-wxt/entrypoints/utils/epicPurchaseDone.ts
  var LAUNCHER_PROMPT_SELECTOR = [
    "#launcher-onboard-install-prompt-title",
    "#launcher-onboard-rewards-intro-title",
    "#launcher-onboard-install-retry-title"
  ].join(", ");
  function readEpicPurchaseDone(page, roots, ownedAtGet, labels) {
    if (roots.some((root) => containsPhrase(labels.done, renderedText2(root)))) return "confirmed";
    if (roots.some((root) => root.querySelector(LAUNCHER_PROMPT_SELECTOR) !== null)) return "launcher prompt";
    if (countEpicOwnedButtons(page, labels) > ownedAtGet) return "In Library";
    return null;
  }
  function renderedText2(doc) {
    return doc.body?.innerText ?? "";
  }
  return __toCommonJS(entry_exports);
})();
