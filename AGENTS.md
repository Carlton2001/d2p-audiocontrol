# Consignes du projet

## Rédaction et échanges

- Toujours répondre en français. Rédiger les messages de commit en anglais, brefs et précis, une ligne par changement.
- Lister les hypothèses. En cas d’ambiguïté, présenter les interprétations possibles et demander laquelle retenir. Signaler les contradictions.
- En cas d’arbitrage, présenter deux ou trois options avec leurs compromis et indiquer la plus simple.

## Rechargement à chaud par l’agent

L’utilisateur souhaite que l’agent teste et recharge lui-même les modifications dans sa session GNOME, sans déconnexion.

1. Depuis la racine du dépôt, vérifier les modifications à charger, y compris les fichiers non suivis. Le code s’exécutera dans GNOME Shell. Exécuter `sh tests/reload.sh` pour tester le chargeur avec GJS. Le test provoque volontairement une erreur de syntaxe et doit se terminer avec le code 0.
2. Après toute modification de `extension.js`, `players.js` ou `stylesheet.css`, exécuter soi-même `./reload`. Si de nouvelles dépendances locales sont ajoutées, les inclure dans la copie du script et dans le paquet. Les changements de documentation seuls ne nécessitent aucun rechargement.
3. Vérifier la sortie. Le code 0 et le message `OK build-…` confirment l’activation de cette version. Ils ne valident pas le rendu. En cas de code 1, diagnostiquer l’erreur, corriger et relancer. En cas de code 2, lire le résultat éventuel avec `cat ".reload/$(cat .reload/current)/result"` et vérifier que l’extension est active avec `gnome-extensions info d2p-audiocontrol@carlton2001.github.io`.
4. Si le chargeur est inactif, demander uniquement l’amorçage dans Looking Glass. Communiquer la ligne exacte fournie par `./reload` à coller après Alt+F2 puis `lg`. Cette étape charge aussi la version préparée. Vérifier l’accusé de réception, puis reprendre soi-même les rechargements. GNOME bloque normalement Eval à distance. Ne pas activer le mode non sécurisé.
5. Le chargeur s’arrête à la désactivation de l’extension ou à la fermeture de session. Le script ne remplace pas la version installée. Les modifications de `dev.js` restent soumises au cache GJS et les métadonnées ne sont pas rechargées. Ne pas embarquer le chargeur ni `.reload/` dans l’archive distribuée.
