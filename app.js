// Variables globales pour suivre l'état de l'application
let lastModifiedField = null;
let isTranslating = false;
let recognition = null; // Instance de SpeechRecognition
let isListening = false; // Écoute vocale en cours
let currentLanguage = 'fr-FR'; // Langue par défaut
let speechBaseText = ''; // Texte du champ cible avant le début de la dictée
let speechSelectionActive = false; // Une sélection était active au clic sur le micro
let speechPrefix = ''; // Texte du champ situé avant la sélection remplacée
let speechSuffix = ''; // Texte du champ situé après la sélection remplacée
let lastDictatedText = ''; // Dernier transcript appliqué (anti-doublon)
let isSpeaking = false; // Lecture vocale en cours
let currentUtterance = null; // Énoncé en cours de lecture (anti-événements tardifs)
let lastTranslationDirection = null; // Dernier sens traduit : 'fr-en' (input -> output) ou 'en-fr' (output -> input)
let autoSpeakAfterTranslation = false; // Lecture vocale automatique de la traduction issue du micro

// Langues disponibles : nom affiché (français), code BCP47 (dictée / TTS) et placeholder traduit
const LANGUAGES = {
    fr: {
        name: 'Français',
        speech: 'fr-FR',
        placeholder: 'Écrivez votre texte en français ici...'
    },
    en: {
        name: 'Anglais',
        speech: 'en-US',
        placeholder: 'Write your English text here...'
    },
    de: {
        name: 'Allemand',
        speech: 'de-DE',
        placeholder: 'Schreiben Sie Ihren Text hier auf Deutsch...'
    },
    es: {
        name: 'Espagnol',
        speech: 'es-ES',
        placeholder: 'Escriba su texto en español aquí...'
    },
    it: {
        name: 'Italien',
        speech: 'it-IT',
        placeholder: 'Scrivi il tuo testo in italiano qui...'
    },
    nl: {
        name: 'Néerlandais',
        speech: 'nl-NL',
        placeholder: 'Schrijf uw tekst hier in het Nederlands...'
    }
};

let inputLang = 'fr'; // Langue sélectionnée pour #input-text
let outputLang = 'en'; // Langue sélectionnée pour #output-text
let speechTargetField = 'input'; // Champ cible de la dictée en cours ('input' ou 'output')
let speechTranscript = ''; // Transcript cumulé de la dictée en cours
let lastSpeechActivityAt = 0; // Horodatage de la dernière activité vocale détectée
let silenceTimer = null; // Timer de détection du silence vocal
let speechErrorOccurred = false; // Une erreur de reconnaissance s'est produite
let speechStopRequested = false; // Arrêt volontaire de la dictée (silence détecté ou clic manuel)
let speechSessionBase = ''; // Transcript cumulé avant un redémarrage automatique
let speechRestartAttempts = 0; // Redémarrages consécutifs sans nouvelle activité vocale

// Seuil de silence vocal (en ms) au bout duquel la dictée s'arrête automatiquement
const SPEECH_SILENCE_THRESHOLD_MS = 2000;
// Nombre maximal de redémarrages automatiques consécutifs sans nouvelle parole
const SPEECH_MAX_RESTART_ATTEMPTS = 10;

// Historique des traductions
const HISTORY_STORAGE_KEY = 'translationHistory';
const MAX_HISTORY_ITEMS = 50; // Nombre maximal d'entrées conservées

// Éléments DOM
const inputText = document.getElementById('input-text');
const outputText = document.getElementById('output-text');
const translateBtn = document.getElementById('translate-btn');
const speechBtn = document.getElementById('speech-btn');
const speakBtn = document.getElementById('speak-btn');
const statusMessage = document.getElementById('status-message');
const historyList = document.getElementById('history-list');
const historyEmpty = document.getElementById('history-empty');
const exportHistoryBtn = document.getElementById('export-history-btn');
const clearHistoryBtn = document.getElementById('clear-history-btn');
const inputLangLabel = document.getElementById('input-lang-label');
const outputLangLabel = document.getElementById('output-lang-label');
const inputLangBtn = document.getElementById('input-lang-btn');
const outputLangBtn = document.getElementById('output-lang-btn');
const inputLangMenu = document.getElementById('input-lang-menu');
const outputLangMenu = document.getElementById('output-lang-menu');
const resetBtn = document.getElementById('reset-btn');

// Initialisation de l'application
document.addEventListener('DOMContentLoaded', function() {
    // Restaurer les textes et les langues depuis localStorage si disponibles
    restoreFromLocalStorage();

    // Construire les listes déroulantes de langues et afficher l'état initial
    buildLanguageMenus();
    updateLanguageUI();

    // Sélecteurs de langue : ouverture / fermeture des listes déroulantes
    inputLangBtn.addEventListener('click', function(event) {
        event.stopPropagation();
        toggleLanguageMenu('input');
    });

    outputLangBtn.addEventListener('click', function(event) {
        event.stopPropagation();
        toggleLanguageMenu('output');
    });

    // Un clic en dehors des listes ou un appui sur Échap les referme
    document.addEventListener('click', closeLanguageMenus);
    document.addEventListener('keydown', function(event) {
        if (event.key === 'Escape') {
            closeLanguageMenus();
        }
    });

    // Ajouter les écouteurs d'événements
    inputText.addEventListener('input', function() {
        lastModifiedField = 'input';
        saveToLocalStorage(); // Sauvegarder automatiquement lors des modifications
    });

    outputText.addEventListener('input', function() {
        lastModifiedField = 'output';
        saveToLocalStorage(); // Sauvegarder automatiquement lors des modifications
    });

    // Mémoriser le dernier champ utilisé pour choisir la langue du micro
    inputText.addEventListener('click', function() {
        lastModifiedField = 'input';
        currentLanguage = LANGUAGES[inputLang].speech;
    });

    inputText.addEventListener('focus', function() {
        lastModifiedField = 'input';
        currentLanguage = LANGUAGES[inputLang].speech;
    });

    outputText.addEventListener('click', function() {
        lastModifiedField = 'output';
        currentLanguage = LANGUAGES[outputLang].speech;
    });

    outputText.addEventListener('focus', function() {
        lastModifiedField = 'output';
        currentLanguage = LANGUAGES[outputLang].speech;
    });

    translateBtn.addEventListener('click', translateText);

    // Écouteur du bouton micro attaché dès le chargement de la page
    speechBtn.addEventListener('click', handleSpeechClick);

    // Écouteur du bouton de lecture vocale
    speakBtn.addEventListener('click', handleSpeakClick);

    // Historique : affichage initial et boutons d'export / suppression totale
    renderHistory();
    exportHistoryBtn.addEventListener('click', exportHistoryCSV);
    clearHistoryBtn.addEventListener('click', clearAllHistory);

    // Bouton de réinitialisation : efface le contenu des deux champs
    resetBtn.addEventListener('click', resetTextFields);
});

// ===================== Gestion des langues =====================

// Construit la liste déroulante des langues pour chacun des deux champs
function buildLanguageMenus() {
    [
        { field: 'input', menu: inputLangMenu },
        { field: 'output', menu: outputLangMenu }
    ].forEach(function(target) {
        target.menu.innerHTML = '';

        Object.keys(LANGUAGES).forEach(function(langKey) {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'language-menu-item';
            item.setAttribute('role', 'menuitemradio');
            item.dataset.lang = langKey;
            item.textContent = LANGUAGES[langKey].name;

            item.addEventListener('click', function(event) {
                event.stopPropagation();
                selectLanguage(target.field, langKey);
                closeLanguageMenus();
            });

            target.menu.appendChild(item);
        });
    });
}

// Met à jour les libellés et les placeholders selon les langues sélectionnées
function updateLanguageUI() {
    inputLangLabel.textContent = LANGUAGES[inputLang].name;
    outputLangLabel.textContent = LANGUAGES[outputLang].name;
    inputText.placeholder = LANGUAGES[inputLang].placeholder;
    outputText.placeholder = LANGUAGES[outputLang].placeholder;

    markSelectedLanguage(inputLangMenu, inputLang);
    markSelectedLanguage(outputLangMenu, outputLang);
}

// Met en évidence la langue actuellement sélectionnée dans une liste déroulante
function markSelectedLanguage(menu, langKey) {
    const items = menu.querySelectorAll('.language-menu-item');

    items.forEach(function(item) {
        const isSelected = item.dataset.lang === langKey;
        item.classList.toggle('selected', isSelected);
        item.setAttribute('aria-checked', isSelected ? 'true' : 'false');
    });
}

// Sélectionne une langue pour un champ.
// Une même langue ne peut pas être utilisée par les deux champs : choisir la langue
// déjà prise par l'autre champ échange automatiquement les deux langues.
function selectLanguage(field, langKey) {
    if (!LANGUAGES[langKey]) {
        return;
    }

    if (field === 'input') {
        if (inputLang === langKey) return;
        if (langKey === outputLang) outputLang = inputLang;
        inputLang = langKey;
    } else {
        if (outputLang === langKey) return;
        if (langKey === inputLang) inputLang = outputLang;
        outputLang = langKey;
    }

    updateLanguageUI();
    saveToLocalStorage();
}

// Ouvre ou referme la liste déroulante de langues d'un champ
function toggleLanguageMenu(field) {
    const menu = (field === 'input') ? inputLangMenu : outputLangMenu;
    const btn = (field === 'input') ? inputLangBtn : outputLangBtn;
    const isOpen = menu.classList.contains('open');

    closeLanguageMenus();

    if (!isOpen) {
        menu.classList.add('open');
        btn.setAttribute('aria-expanded', 'true');
    }
}

// Referme toutes les listes déroulantes de langues
function closeLanguageMenus() {
    [
        { menu: inputLangMenu, btn: inputLangBtn },
        { menu: outputLangMenu, btn: outputLangBtn }
    ].forEach(function(target) {
        target.menu.classList.remove('open');
        target.btn.setAttribute('aria-expanded', 'false');
    });
}

// Efface le contenu des deux champs d'édition
function resetTextFields() {
    inputText.value = '';
    outputText.value = '';
    lastModifiedField = null;
    saveToLocalStorage();
    showStatus('Champs effacés', 'info');
}

// Gestion du clic sur le bouton de lecture vocale (synthèse vocale native)
function handleSpeakClick() {
    const synthesis = window.speechSynthesis;

    // Un second clic pendant la lecture arrête proprement la lecture en cours
    if (isSpeaking || (synthesis && synthesis.speaking)) {
        if (synthesis) {
            synthesis.cancel();
        }
        stopSpeakingState();
        showStatus('Lecture arrêtée', 'info');
        return;
    }

    if (!synthesis || typeof SpeechSynthesisUtterance === 'undefined') {
        showStatus('Lecture vocale non supportée par ce navigateur', 'error');
        return;
    }

    // On lit le RÉSULTAT de la dernière traduction, d'après le dernier champ utilisé :
    // - #input-text utilisé en dernier : on lit #output-text dans la langue de sortie
    // - #output-text utilisé en dernier : on lit #input-text dans la langue d'entrée
    const readOutput = (lastModifiedField !== 'output');
    let langKey = readOutput ? outputLang : inputLang;
    let text = (readOutput ? outputText.value : inputText.value).trim();

    // Repli : le champ cible est vide mais l'autre champ contient du texte.
    // On lit alors le texte disponible dans sa langue correspondante.
    if (!text) {
        const fallbackText = (readOutput ? inputText.value : outputText.value).trim();

        if (fallbackText) {
            langKey = readOutput ? inputLang : outputLang;
            text = fallbackText;
        }
    }

    if (!text) {
        showStatus('Aucun texte à lire', 'error');
        return;
    }

    speakText(text, LANGUAGES[langKey].speech);
}

// Lecture vocale d'un texte dans une langue donnée (utilisée par le bouton 🔊 et par la dictée)
function speakText(text, lang) {
    const synthesis = window.speechSynthesis;

    if (!synthesis || typeof SpeechSynthesisUtterance === 'undefined') {
        showStatus('Lecture vocale non supportée par ce navigateur', 'error');
        return;
    }

    // Toute lecture en cours ou en attente est remplacée par la nouvelle
    if (synthesis.speaking || synthesis.pending) {
        synthesis.cancel();
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    currentUtterance = utterance;

    utterance.onstart = function() {
        if (currentUtterance !== utterance) return;

        isSpeaking = true;
        speakBtn.classList.add('speaking');
        speakBtn.title = 'Arrêter la lecture';
        showStatus('🔊 Lecture en cours...', 'info');
    };

    utterance.onend = function() {
        // Ignore les événements d'une lecture déjà annulée/remplacée
        if (currentUtterance !== utterance) return;

        stopSpeakingState();
        showStatus('Lecture terminée', 'success');
    };

    utterance.onerror = function(event) {
        // Une lecture annulée par l'utilisateur n'est pas une erreur réelle
        if (currentUtterance !== utterance || event.error === 'canceled' || event.error === 'interrupted') return;

        console.error('Erreur de lecture vocale:', event.error);
        stopSpeakingState();
        showStatus('Erreur de lecture vocale : ' + event.error, 'error');
    };

    try {
        synthesis.speak(utterance);
    } catch (error) {
        console.error('Erreur lors du démarrage de la lecture vocale:', error);
        stopSpeakingState();
        showStatus('Impossible de démarrer la lecture vocale : ' + error.message, 'error');
    }
}

// Réinitialise l'état visuel et logique de la lecture vocale
function stopSpeakingState() {
    isSpeaking = false;
    currentUtterance = null;
    speakBtn.classList.remove('speaking');
    speakBtn.title = 'Lire le texte à voix haute';
}

// Planifie la vérification du silence vocal après la dernière activité détectée
function scheduleSilenceCheck() {
    clearSilenceTimer();

    silenceTimer = setTimeout(function() {
        silenceTimer = null;

        const elapsed = Date.now() - lastSpeechActivityAt;

        if (elapsed >= SPEECH_SILENCE_THRESHOLD_MS) {
            // Silence suffisamment long : on termine la dictée
            speechStopRequested = true;

            if (isListening && recognition) {
                try {
                    recognition.stop();
                } catch (error) {
                    console.error('Erreur lors de l\'arrêt de la reconnaissance:', error);
                    isListening = false;
                    speechBtn.classList.remove('listening');
                    speechBtn.title = 'Microphone';
                    applySpeechTranscript();
                }
            } else {
                // Aucune écoute active : on applique directement le transcript recueilli
                isListening = false;
                speechBtn.classList.remove('listening');
                speechBtn.title = 'Microphone';
                applySpeechTranscript();
            }
        } else {
            // De l'activité vocale a été détectée entre-temps : on replanifie
            scheduleSilenceCheck();
        }
    }, SPEECH_SILENCE_THRESHOLD_MS);
}

// Annule le timer de détection de silence en cours
function clearSilenceTimer() {
    if (silenceTimer !== null) {
        clearTimeout(silenceTimer);
        silenceTimer = null;
    }
}

// Concatène deux portions de transcript en évitant les espaces superflus
function joinTranscriptParts(first, second) {
    const a = (first || '').trim();
    const b = (second || '').trim();
    return a ? (b ? a + ' ' + b : a) : b;
}

// Redémarre automatiquement la reconnaissance après une fin spontanée du navigateur
function restartSpeechRecognition() {
    if (!recognition || speechStopRequested || speechErrorOccurred) {
        return;
    }

    if (speechRestartAttempts >= SPEECH_MAX_RESTART_ATTEMPTS) {
        // Trop de redémarrages consécutifs sans nouvelle parole : on arrête proprement
        speechStopRequested = true;
        isListening = false;
        speechBtn.classList.remove('listening');
        speechBtn.title = 'Microphone';
        clearSilenceTimer();
        applySpeechTranscript();
        return;
    }

    try {
        speechRestartAttempts++;
        recognition.start();
    } catch (error) {
        // La session précédente n'est pas encore totalement libérée : nouvelle tentative
        setTimeout(function() {
            restartSpeechRecognition();
        }, 200);
    }
}

// Applique le transcript complet de la dictée au champ cible (une seule fois, à la fin)
function applySpeechTranscript() {
    const transcript = speechTranscript;
    speechTranscript = '';

    if (!transcript) {
        return;
    }

    // Transcript identique au précédent : on l'ignore
    if (transcript === lastDictatedText) {
        return;
    }

    lastDictatedText = transcript;

    const targetField = (speechTargetField === 'output') ? outputText : inputText;
    let newValue;
    let caretPosition = null;

    if (speechSelectionActive) {
        // Remplacement : le texte sélectionné laisse place au transcript dicté,
        // le texte avant et après la sélection est conservé tel quel
        const needsSpaceBefore = speechPrefix && !/\s$/.test(speechPrefix);
        const needsSpaceAfter = speechSuffix && !/^\s/.test(speechSuffix);

        newValue = speechPrefix + (needsSpaceBefore ? ' ' : '') + transcript + (needsSpaceAfter ? ' ' : '') + speechSuffix;

        // Le curseur sera placé juste après le texte dicté
        caretPosition = speechPrefix.length + (needsSpaceBefore ? 1 : 0) + transcript.length;
    } else {
        // Le champ est reconstruit : texte d'origine + transcript complet
        // (aucune répétition possible, contrairement à un ajout successif)
        newValue = speechBaseText ? speechBaseText + ' ' + transcript : transcript;
    }

    // Copier le texte dans le champ correspondant à la dictée
    if (speechTargetField === 'input') {
        lastModifiedField = 'input';
        inputText.value = newValue;
    } else {
        lastModifiedField = 'output';
        outputText.value = newValue;
    }

    // Curseur positionné après le texte dicté (cas du remplacement d'une sélection)
    if (caretPosition !== null) {
        targetField.setSelectionRange(caretPosition, caretPosition);
    }

    saveToLocalStorage();

    // Traduction immédiate du texte dicté, suivie automatiquement de sa lecture vocale
    autoSpeakAfterTranslation = true;
    translateText();
}

// Gestion du clic sur le bouton micro (dictée vocale)
function handleSpeechClick() {
    // Retour visuel immédiat, avant toute autre opération
    showStatus('Initialisation du micro...', 'info');

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
        showStatus('Reconnaissance vocale non supportée par ce navigateur', 'error');
        return;
    }

    // Un second clic pendant l'écoute arrête la reconnaissance
    if (isListening && recognition) {
        speechStopRequested = true;
        try {
            recognition.stop();
        } catch (error) {
            console.error('Erreur lors de l\'arrêt de la reconnaissance:', error);
        }
        return;
    }

    // Champ cible de la dictée : on dicte dans le champ utilisé en dernier,
    // dans la langue sélectionnée pour ce champ
    speechTargetField = (lastModifiedField === 'output') ? 'output' : 'input';
    currentLanguage = LANGUAGES[speechTargetField === 'output' ? outputLang : inputLang].speech;

    // Nouvelle instance à chaque clic pour repartir d'un état propre
    recognition = new SpeechRecognition();
    recognition.lang = currentLanguage;
    recognition.interimResults = true;
    // Mode continu : la reconnaissance ne s'arrête plus toute seule après quelques secondes.
    // C'est la détection de silence (scheduleSilenceCheck) qui met fin à la dictée.
    recognition.continuous = true;
    recognition.maxAlternatives = 1;

    // Champ cible de la dictée
    const targetField = (speechTargetField === 'output') ? outputText : inputText;

    // Réinitialiser l'état de la session de dictée
    speechTranscript = '';
    speechSessionBase = '';
    speechStopRequested = false;
    speechErrorOccurred = false;
    speechRestartAttempts = 0;
    lastSpeechActivityAt = Date.now();
    clearSilenceTimer();

    // Une sélection active signifie que la dictée doit REMPLACER le texte sélectionné.
    // Sans sélection, la dictée s'ajoute à la suite du texte existant.
    speechSelectionActive = targetField.selectionStart !== targetField.selectionEnd;

    if (speechSelectionActive) {
        // On mémorise le texte entourant la sélection pour reconstruire le champ
        speechPrefix = targetField.value.slice(0, targetField.selectionStart);
        speechSuffix = targetField.value.slice(targetField.selectionEnd);
        speechBaseText = '';
    } else {
        speechPrefix = '';
        speechSuffix = '';
        // Instantané du champ cible avant la dictée : le champ sera toujours reconstruit
        // à partir de cette base, ce qui évite toute répétition de mots
        speechBaseText = targetField.value.trim();
    }

    lastDictatedText = '';

    recognition.onstart = function() {
        isListening = true;
        speechBtn.classList.add('listening');
        speechBtn.title = 'Écoute en cours...';
        showStatus('🎤 Parlez maintenant...', 'info');
    };

    recognition.onresult = function(event) {
        if (!event.results || event.results.length === 0) {
            return;
        }

        // Toute activité vocale (interim ou final) repousse l'arrêt automatique
        lastSpeechActivityAt = Date.now();
        scheduleSilenceCheck();

        // Chrome peut déclencher onresult plusieurs fois avec des résultats cumulatifs
        // (results[0] = début de la phrase, results[1] = suite, etc.).
        // On reconstitue donc l'intégralité du transcript final de la session.
        let transcript = '';

        for (let i = 0; i < event.results.length; i++) {
            const result = event.results[i];
            if (result.isFinal && result[0]) {
                transcript += result[0].transcript + ' ';
            }
        }

        transcript = transcript.replace(/\s+/g, ' ').trim();

        // Le transcript est conservé pour être appliqué à la fin de la dictée
        // (quand la reconnaissance s'arrête après un silence suffisamment long).
        // speechSessionBase contient les segments déjà reconnus avant un redémarrage.
        if (transcript) {
            speechTranscript = joinTranscriptParts(speechSessionBase, transcript);
            speechRestartAttempts = 0;
        }
    };

    recognition.onerror = function(event) {
        console.error('Erreur de reconnaissance vocale:', event.error);

        // "no-speech" : simple absence de parole sur ce segment.
        // On laisse onend redémarrer la reconnaissance pour continuer la dictée.
        if (event.error === 'no-speech') {
            return;
        }

        // Erreur fatale : on arrête la dictée et on informe l'utilisateur
        speechErrorOccurred = true;
        clearSilenceTimer();
        isListening = false;
        speechBtn.classList.remove('listening');
        speechBtn.title = 'Microphone';
        showStatus('Erreur de reconnaissance : ' + event.error, 'error');
    };

    recognition.onend = function() {
        // Cas 1 : arrêt volontaire (silence de 2 s détecté ou second clic sur le micro)
        if (speechStopRequested) {
            clearSilenceTimer();
            isListening = false;
            speechBtn.classList.remove('listening');
            speechBtn.title = 'Microphone';
            applySpeechTranscript();
            return;
        }

        // Cas 2 : erreur fatale : on ne redémarre pas
        if (speechErrorOccurred) {
            clearSilenceTimer();
            isListening = false;
            speechBtn.classList.remove('listening');
            speechBtn.title = 'Microphone';
            return;
        }

        // Cas 3 : fin spontanée du navigateur (respiration, courte pause, "no-speech"...)
        // La dictée n'est pas terminée : on conserve le transcript accumulé
        // et on redémarre automatiquement la reconnaissance.
        speechSessionBase = speechTranscript;

        // Le timer de silence doit continuer de courir pendant le redémarrage
        if (silenceTimer === null) {
            scheduleSilenceCheck();
        }

        restartSpeechRecognition();
    };

    try {
        recognition.start();
    } catch (error) {
        console.error('Erreur lors du démarrage de la reconnaissance:', error);
        isListening = false;
        speechBtn.classList.remove('listening');
        showStatus('Impossible de démarrer la reconnaissance vocale : ' + error.message, 'error');
    }
}

// Fonction de traduction avec MyMemory (fonctionne dans les deux sens fr|en et en|fr)
async function translateText() {
    if (isTranslating) return;

    // Lecture automatique : uniquement pour une traduction issue d'une dictée vocale
    const shouldAutoSpeak = autoSpeakAfterTranslation;
    autoSpeakAfterTranslation = false;

    isTranslating = true;
    showStatus('Traduction en cours...', 'info');

    try {
        const inputTextValue = inputText.value.trim();
        const outputTextValue = outputText.value.trim();

        // Si aucun texte à traduire
        if (!inputTextValue && !outputTextValue) {
            showStatus('Veuillez saisir du texte à traduire', 'error');
            return;
        }

        // Sens de traduction : champ modifié en dernier (fr|en par défaut)
        let direction = (lastModifiedField === 'output') ? 'output' : 'input';

        // Si le champ source est vide mais que l'autre contient du texte, on inverse le sens
        if (direction === 'input' && !inputTextValue && outputTextValue) {
            direction = 'output';
        } else if (direction === 'output' && !outputTextValue && inputTextValue) {
            direction = 'input';
        }

        let textToTranslate = '';
        let langPair = '';

        // Langues source et cible selon le champ modifié
        const sourceLang = (direction === 'input') ? inputLang : outputLang;
        const targetLang = (direction === 'input') ? outputLang : inputLang;

        if (direction === 'input') {
            // Traduire depuis la langue du champ d'entrée vers celle du champ de sortie
            textToTranslate = inputTextValue;
        } else {
            // Traduire depuis la langue du champ de sortie vers celle du champ d'entrée
            textToTranslate = outputTextValue;
        }

        langPair = sourceLang + '|' + targetLang;

        if (!textToTranslate) {
            showStatus('Veuillez saisir du texte à traduire', 'error');
            return;
        }

        // Appel API MyMemory
        const response = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(textToTranslate)}&langpair=${langPair}`);

        if (!response.ok) {
            throw new Error(`Erreur HTTP: ${response.status}`);
        }

        const data = await response.json();

        if (data.responseStatus !== 200) {
            throw new Error(data.responseDetails || 'Erreur de traduction');
        }

        const translatedText = (data.responseData && data.responseData.translatedText) || '';

        // Afficher le texte traduit dans l'autre champ
        if (direction === 'input') {
            outputText.value = translatedText;
        } else {
            inputText.value = translatedText;
        }

        lastTranslationDirection = sourceLang + '-' + targetLang;

        // Enregistrer la traduction réussie dans l'historique.
        // La dictée vocale passe également par cette fonction : bouton et dictée
        // alimentent donc l'historique de la même façon.
        saveToHistory(
            direction,
            sourceLang,
            targetLang,
            textToTranslate,
            translatedText
        );

        saveToLocalStorage();
        showStatus('Traduction terminée', 'success');

        // La traduction provient du micro : le texte to speech démarre directement
        if (shouldAutoSpeak && translatedText) {
            // Le micro est coupé avant la lecture pour éviter que la voix soit captée
            if (isListening && recognition) {
                try {
                    recognition.stop();
                } catch (error) {
                    console.error('Erreur lors de l\'arrêt de la reconnaissance:', error);
                }
            }

            speakText(translatedText, LANGUAGES[targetLang].speech);
        }
    } catch (error) {
        console.error('Erreur de traduction:', error);
        showStatus(`Erreur de traduction: ${error.message}`, 'error');
    } finally {
        isTranslating = false;
    }
}

// Fonction pour afficher les messages d'état
function showStatus(message, type) {
    statusMessage.textContent = message;
    statusMessage.className = `status-message ${type}`;

    // Effacer le message après 3 secondes si ce n'est pas une erreur
    if (type !== 'error') {
        setTimeout(() => {
            if (statusMessage.textContent === message) {
                statusMessage.textContent = '';
                statusMessage.className = 'status-message';
            }
        }, 3000);
    }
}

// Fonction pour sauvegarder les textes dans localStorage
function saveToLocalStorage() {
    const data = {
        inputText: inputText.value,
        outputText: outputText.value,
        lastModifiedField: lastModifiedField,
        inputLang: inputLang,
        outputLang: outputLang
    };
    
    try {
        localStorage.setItem('translationAppData', JSON.stringify(data));
    } catch (error) {
        console.error('Erreur lors de la sauvegarde dans localStorage:', error);
    }
}

// Fonction pour restaurer les textes depuis localStorage
function restoreFromLocalStorage() {
    try {
        const savedData = localStorage.getItem('translationAppData');
        if (savedData) {
            const data = JSON.parse(savedData);
            inputText.value = data.inputText || '';
            outputText.value = data.outputText || '';
            lastModifiedField = data.lastModifiedField || null;

            // Restaurer les langues sélectionnées si valides
            if (data.inputLang && LANGUAGES[data.inputLang]) {
                inputLang = data.inputLang;
            }
            if (data.outputLang && LANGUAGES[data.outputLang]) {
                outputLang = data.outputLang;
            }

            // Par sécurité, les deux champs ne doivent jamais partager la même langue
            if (inputLang === outputLang) {
                outputLang = (inputLang === 'en') ? 'fr' : 'en';
            }
        }
    } catch (error) {
        console.error('Erreur lors de la restauration depuis localStorage:', error);
    }
}

// ===================== Historique des traductions =====================

// Charge l'historique depuis localStorage (tableau d'entrées)
function loadHistory() {
    try {
        const savedHistory = localStorage.getItem(HISTORY_STORAGE_KEY);
        if (!savedHistory) {
            return [];
        }
        const history = JSON.parse(savedHistory);
        return Array.isArray(history) ? history : [];
    } catch (error) {
        console.error('Erreur lors du chargement de l\'historique:', error);
        return [];
    }
}

// Sauvegarde le tableau d'historique dans localStorage
function persistHistory(history) {
    try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch (error) {
        console.error('Erreur lors de la sauvegarde de l\'historique:', error);
    }
}

// Ajoute une entrée en tête de l'historique (limité à MAX_HISTORY_ITEMS)
function saveToHistory(sourceField, sourceLang, targetLang, originalText, translatedText) {
    // On n'enregistre que les traductions complètes et réussies
    if (!originalText || !translatedText) {
        return;
    }

    const history = loadHistory();

    history.unshift({
        id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
        timestamp: new Date().toISOString(),
        direction: sourceLang + '-' + targetLang, // ex. 'fr-en', 'de-es', ...
        sourceField: sourceField, // 'input' ou 'output' : champ contenant le texte original
        sourceLang: sourceLang,
        targetLang: targetLang,
        originalText: originalText,
        translatedText: translatedText
    });

    // Les entrées les plus anciennes sont supprimées au-delà de la limite
    persistHistory(history.slice(0, MAX_HISTORY_ITEMS));
    renderHistory();
}

// Retourne les langues source/cible et le champ source d'une entrée d'historique
// (compatible avec les anciennes entrées ne contenant que le champ direction)
function getHistoryEntryInfo(entry) {
    if (entry.sourceLang && entry.targetLang && LANGUAGES[entry.sourceLang] && LANGUAGES[entry.targetLang]) {
        return {
            sourceLang: entry.sourceLang,
            targetLang: entry.targetLang,
            sourceField: entry.sourceField === 'output' ? 'output' : 'input'
        };
    }

    if (entry.direction === 'en-fr') {
        return { sourceLang: 'en', targetLang: 'fr', sourceField: 'output' };
    }

    return { sourceLang: 'fr', targetLang: 'en', sourceField: 'input' };
}

// Formate une date ISO en date/heure lisible (jj/mm/aaaa hh:mm)
function formatHistoryDate(isoDate) {
    const date = new Date(isoDate);
    if (isNaN(date.getTime())) {
        return '';
    }
    return date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

// Reconstruit l'affichage de l'historique
function renderHistory() {
    const history = loadHistory();
    historyList.innerHTML = '';

    if (history.length === 0) {
        historyEmpty.style.display = 'block';
        return;
    }

    historyEmpty.style.display = 'none';

    history.forEach(function(entry) {
        const item = document.createElement('div');
        item.className = 'history-item';

        // Partie cliquable : recharge les textes et les réécoute
        const content = document.createElement('button');
        content.type = 'button';
        content.className = 'history-item-content';
        content.title = 'Recharger cette traduction dans les champs';

        const info = getHistoryEntryInfo(entry);

        const meta = document.createElement('div');
        meta.className = 'history-item-meta';
        meta.textContent = info.sourceLang.toUpperCase() + ' → ' + info.targetLang.toUpperCase() + ' · ' + formatHistoryDate(entry.timestamp);

        const original = document.createElement('div');
        original.className = 'history-item-original';
        original.textContent = entry.originalText;

        const translated = document.createElement('div');
        translated.className = 'history-item-translated';
        translated.textContent = entry.translatedText;

        content.appendChild(meta);
        content.appendChild(original);
        content.appendChild(translated);

        content.addEventListener('click', function() {
            reloadHistoryEntry(entry.id);
        });

        // Bouton individuel de suppression
        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'history-delete-btn';
        deleteBtn.title = 'Supprimer cette entrée';
        deleteBtn.setAttribute('aria-label', 'Supprimer cette entrée');
        deleteBtn.textContent = '🗑️';

        deleteBtn.addEventListener('click', function(event) {
            event.stopPropagation();
            deleteHistoryEntry(entry.id);
        });

        item.appendChild(content);
        item.appendChild(deleteBtn);
        historyList.appendChild(item);
    });
}

// Recharge une entrée dans les champs et la réécoute
function reloadHistoryEntry(id) {
    const entry = loadHistory().find(function(item) {
        return item.id === id;
    });

    if (!entry) {
        return;
    }

    const info = getHistoryEntryInfo(entry);

    if (info.sourceField === 'input') {
        inputText.value = entry.originalText;
        outputText.value = entry.translatedText;
        lastModifiedField = 'input';
        inputLang = info.sourceLang;
        outputLang = info.targetLang;
    } else {
        outputText.value = entry.originalText;
        inputText.value = entry.translatedText;
        lastModifiedField = 'output';
        outputLang = info.sourceLang;
        inputLang = info.targetLang;
    }

    // Les langues de l'entrée redeviennent celles affichées pour les deux champs
    currentLanguage = LANGUAGES[info.targetLang].speech;

    updateLanguageUI();
    saveToLocalStorage();
    showStatus('Traduction rechargée depuis l\'historique', 'success');

    // Réécoute du texte traduit dans sa langue
    speakText(entry.translatedText, LANGUAGES[info.targetLang].speech);
}

// Supprime une entrée de l'historique
function deleteHistoryEntry(id) {
    const history = loadHistory().filter(function(item) {
        return item.id !== id;
    });

    persistHistory(history);
    renderHistory();
    showStatus('Entrée supprimée de l\'historique', 'info');
}

// Supprime tout l'historique (après confirmation)
function clearAllHistory() {
    if (loadHistory().length === 0) {
        showStatus('L\'historique est déjà vide', 'info');
        return;
    }

    if (!window.confirm('Supprimer définitivement tout l\'historique des traductions ?')) {
        return;
    }

    persistHistory([]);
    renderHistory();
    showStatus('Historique entièrement effacé', 'success');
}

// Échappe une valeur pour un champ CSV (guillemets doubles, guillemets internes doublés)
function escapeCsvValue(value) {
    return '"' + String(value == null ? '' : value).replace(/"/g, '""') + '"';
}

// Exporte tout l'historique dans un fichier CSV (séparateur ';', compatible Excel)
function exportHistoryCSV() {
    const history = loadHistory();

    if (history.length === 0) {
        showStatus('Aucune entrée à exporter', 'error');
        return;
    }

    const lines = ['Date;Sens;Texte original;Texte traduit'];

    history.forEach(function(entry) {
        const info = getHistoryEntryInfo(entry);

        lines.push([
            escapeCsvValue(formatHistoryDate(entry.timestamp)),
            escapeCsvValue(info.sourceLang.toUpperCase() + ' → ' + info.targetLang.toUpperCase()),
            escapeCsvValue(entry.originalText),
            escapeCsvValue(entry.translatedText)
        ].join(';'));
    });

    // BOM UTF-8 pour que les accents s'affichent correctement dans Excel
    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const now = new Date();
    const datePart = now.getFullYear() + '-' +
        String(now.getMonth() + 1).padStart(2, '0') + '-' +
        String(now.getDate()).padStart(2, '0');

    const link = document.createElement('a');
    link.href = url;
    link.download = 'historique-traductions-' + datePart + '.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showStatus('Historique exporté en CSV', 'success');
}

// Gestion des événements hors ligne
window.addEventListener('offline', function() {
    showStatus('Vous êtes actuellement hors ligne. Les textes sont sauvegardés localement.', 'error');
});

window.addEventListener('online', function() {
    showStatus('Connexion internet rétablie', 'success');
});