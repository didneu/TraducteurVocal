// Service Worker pour le caching hors ligne

// Version courante de l'application : à incrémenter (+1) à chaque mise à jour.
// Important : ce numéro doit rester identique à celui affiché sous le titre
// dans index.html (élément .app-version), au format "Version N".
const APP_VERSION = 1;
const CACHE_NAME = 'translation-app-v' + APP_VERSION;
// Les icônes sont intégrées en data URI dans manifest.json et index.html :
// aucun fichier image externe n'est requis (pas de favicon.ico à mettre en cache).
const urlsToCache = [
    './',
    './index.html',
    './style.css',
    './app.js',
    './manifest.json'
];

// Installation du service worker
self.addEventListener('install', function(event) {
    console.log('Service Worker installation');
    
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(function(cache) {
                console.log('Ouverture du cache');
                return cache.addAll(urlsToCache);
            })
            .then(function() {
                console.log('Tous les fichiers sont mis en cache');
                return self.skipWaiting();
            })
            .catch(function(error) {
                console.error('Erreur lors du caching:', error);
            })
    );
});

// Activation du service worker
self.addEventListener('activate', function(event) {
    console.log('Service Worker activation');
    
    const cacheWhitelist = [CACHE_NAME];
    
    event.waitUntil(
        caches.keys().then(function(cacheNames) {
            return Promise.all(
                cacheNames.map(function(cacheName) {
                    if (cacheWhitelist.indexOf(cacheName) === -1) {
                        console.log('Suppression du cache obsolète:', cacheName);
                        return caches.delete(cacheName);
                    }
                })
            );
        }).then(function() {
            console.log('Service Worker activé et prêt');
            return self.clients.claim();
        })
    );
});

// Gestion des requêtes : stratégie Network-First (réseau d'abord, cache ensuite)
self.addEventListener('fetch', function(event) {
    // Ne pas intercepter les requêtes non GET (POST, etc.)
    if (event.request.method !== 'GET') {
        return;
    }

    // Les requêtes vers d'autres domaines (API de traduction) sont laissées au navigateur
    if (event.request.url.indexOf(self.location.origin) !== 0) {
        return;
    }

    event.respondWith(
        // 1. Essayer d'abord le réseau pour toujours récupérer la dernière version
        fetch(event.request)
            .then(function(networkResponse) {
                // Réponse réseau valide : on met à jour le cache puis on renvoie la réponse fraîche
                if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
                    const responseToCache = networkResponse.clone();

                    caches.open(CACHE_NAME)
                        .then(function(cache) {
                            cache.put(event.request, responseToCache);
                        });
                }

                return networkResponse;
            })
            .catch(function(error) {
                // 2. Réseau indisponible : repli sur le cache
                console.warn('Réseau indisponible, repli sur le cache:', event.request.url);

                return caches.match(event.request)
                    .then(function(cachedResponse) {
                        if (cachedResponse) {
                            return cachedResponse;
                        }

                        // Dernier recours pour la navigation : la page d'accueil en cache
                        if (event.request.destination === 'document') {
                            return caches.match('./index.html');
                        }

                        throw error;
                    });
            })
    );
});