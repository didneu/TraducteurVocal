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

// Initialisation de l'application
document.addEventListener('DOMContentLoaded', function() {
    // Restaurer les textes depuis localStorage si disponibles
    restoreFromLocalStorage();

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
        currentLanguage = 'fr-FR';
    });

    inputText.addEventListener('focus', function() {
        lastModifiedField = 'input';
        currentLanguage = 'fr-FR';
    });

    outputText.addEventListener('click', function() {
        lastModifiedField = 'output';
        currentLanguage = 'en-US';
    });

    outputText.addEventListener('focus', function() {
        lastModifiedField = 'output';
        currentLanguage = 'en-US';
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
});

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
    // - #input-text utilisé en dernier (français -> anglais) : on lit #output-text en en-US
    // - #output-text utilisé en dernier (anglais -> français) : on lit #input-text en fr-FR
    const readOutput = (lastModifiedField !== 'output');
    let lang = readOutput ? 'en-US' : 'fr-FR';
    let text = (readOutput ? outputText.value : inputText.value).trim();

    // Repli : le champ cible est vide mais l'autre champ contient du texte.
    // On lit alors le texte disponible dans sa langue correspondante.
    if (!text) {
        const fallbackText = (readOutput ? inputText.value : outputText.value).trim();

        if (fallbackText) {
            // Le repli inverse la langue : en-US visait le champ anglais, fr-FR le champ français
            lang = readOutput ? 'fr-FR' : 'en-US';
            text = fallbackText;
        }
    }

    if (!text) {
        showStatus('Aucun texte à lire', 'error');
        return;
    }

    speakText(text, lang);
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
        try {
            recognition.stop();
        } catch (error) {
            console.error('Erreur lors de l\'arrêt de la reconnaissance:', error);
        }
        return;
    }

    // Langue : fr-FR si #input-text a été utilisé en dernier, en-US si #output-text
    currentLanguage = (lastModifiedField === 'output') ? 'en-US' : 'fr-FR';

    // Nouvelle instance à chaque clic pour repartir d'un état propre
    recognition = new SpeechRecognition();
    recognition.lang = currentLanguage;
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    // Champ cible de la dictée : #input-text en fr-FR, #output-text en en-US
    const targetField = (currentLanguage === 'fr-FR') ? inputText : outputText;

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

        if (!transcript) {
            return;
        }

        // Transcript identique au précédent : c'est un rappel du même résultat, on l'ignore
        if (transcript === lastDictatedText) {
            return;
        }

        lastDictatedText = transcript;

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

        // Copier le texte dans le champ correspondant à la langue dictée
        if (currentLanguage === 'fr-FR') {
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
    };

    recognition.onerror = function(event) {
        console.error('Erreur de reconnaissance vocale:', event.error);
        isListening = false;
        speechBtn.classList.remove('listening');
        speechBtn.title = 'Microphone';
        showStatus('Erreur de reconnaissance : ' + event.error, 'error');
    };

    recognition.onend = function() {
        isListening = false;
        speechBtn.classList.remove('listening');
        speechBtn.title = 'Microphone';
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

        if (direction === 'input') {
            // Traduire depuis français vers anglais
            textToTranslate = inputTextValue;
            langPair = 'fr|en';
        } else {
            // Traduire depuis anglais vers français
            textToTranslate = outputTextValue;
            langPair = 'en|fr';
        }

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
            lastTranslationDirection = 'fr-en';
        } else {
            inputText.value = translatedText;
            lastTranslationDirection = 'en-fr';
        }

        // Enregistrer la traduction réussie dans l'historique.
        // La dictée vocale passe également par cette fonction : bouton et dictée
        // alimentent donc l'historique de la même façon.
        saveToHistory(
            direction === 'input' ? 'fr-en' : 'en-fr',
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

            speakText(translatedText, direction === 'input' ? 'en-US' : 'fr-FR');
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
        lastModifiedField: lastModifiedField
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
function saveToHistory(direction, originalText, translatedText) {
    // On n'enregistre que les traductions complètes et réussies
    if (!originalText || !translatedText) {
        return;
    }

    const history = loadHistory();

    history.unshift({
        id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
        timestamp: new Date().toISOString(),
        direction: direction, // 'fr-en' ou 'en-fr'
        originalText: originalText,
        translatedText: translatedText
    });

    // Les entrées les plus anciennes sont supprimées au-delà de la limite
    persistHistory(history.slice(0, MAX_HISTORY_ITEMS));
    renderHistory();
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

        const meta = document.createElement('div');
        meta.className = 'history-item-meta';
        meta.textContent = (entry.direction === 'fr-en' ? 'FR → EN' : 'EN → FR') + ' · ' + formatHistoryDate(entry.timestamp);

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

    if (entry.direction === 'fr-en') {
        inputText.value = entry.originalText;
        outputText.value = entry.translatedText;
        lastModifiedField = 'input';
        currentLanguage = 'fr-FR';
    } else {
        inputText.value = entry.translatedText;
        outputText.value = entry.originalText;
        lastModifiedField = 'output';
        currentLanguage = 'en-US';
    }

    saveToLocalStorage();
    showStatus('Traduction rechargée depuis l\'historique', 'success');

    // Réécoute du texte traduit dans sa langue
    speakText(entry.translatedText, entry.direction === 'fr-en' ? 'en-US' : 'fr-FR');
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
        lines.push([
            escapeCsvValue(formatHistoryDate(entry.timestamp)),
            escapeCsvValue(entry.direction === 'fr-en' ? 'FR → EN' : 'EN → FR'),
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