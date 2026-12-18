# Dash to Panel Audio Control

Extension pour GNOME Shell 51 conçue avec Dash to Panel 74. Active les aperçus de fenêtres dans les préférences de Dash to Panel.

## Installation locale

Le dépôt contient les sources. Pour créer le ZIP installable, utilise la commande `gnome-extensions` fournie avec GNOME Shell.

### 1. Récupérer les sources

Si tu as déjà le projet sur ta machine, ouvre un terminal à la racine du dépôt et passe à l’étape 2. Sinon, exécute les commandes suivantes.

```sh
git clone https://github.com/Carlton2001/d2p-audiocontrol.git
cd d2p-audiocontrol
```

### 2. Générer le ZIP

Depuis le dossier qui contient `metadata.json`, lance la commande suivante.

```sh
gnome-extensions pack --force --extra-source=players.js .
```

Cette commande crée **`d2p-audiocontrol@carlton2001.github.io.shell-extension.zip`** dans le dossier courant. L’option `--extra-source=players.js` inclut le module qui communique avec les lecteurs MPRIS. L’option `--force` remplace le ZIP précédent s’il existe.

### 3. Installer et activer l’extension

Installe directement le ZIP généré, sans le décompresser. Cette commande remplace toute version installée avec le même UUID. Si tu utilisais l’ancien UUID, désactive l’ancienne extension avant d’activer la nouvelle.

```sh
gnome-extensions install --force d2p-audiocontrol@carlton2001.github.io.shell-extension.zip
```

Ferme puis rouvre ta session GNOME et active l’extension.

```sh
gnome-extensions enable d2p-audiocontrol@carlton2001.github.io
```

## Vérification

Lance une piste dans Soliton et survole son icône. Clique sur Pause, puis sur Lecture. Vérifie que le bouton change aussi quand tu utilises le lecteur directement. Essaie Précédent et Suivant avec une liste de lecture. Les commandes indisponibles sont grisées. Passe ensuite à une application sans lecteur et vérifie que la barre disparaît.

### Progression

Sous les boutons, le curseur indique le temps écoulé et la durée totale. Clique ou fais glisser le curseur pour te déplacer dans le morceau ou la vidéo. La position est lue chaque seconde pendant l’affichage de l’aperçu. Sans durée ou position disponible, la barre reste masquée. Si le lecteur interdit le déplacement ou ne fournit pas d’identifiant de piste valide, la barre reste en lecture seule.

## Limites

La détection privilégie le processus de la fenêtre, puis l’identifiant du lanceur, le nom du lecteur et le nom du service MPRIS. À priorité égale, le lecteur en cours de lecture est préféré.

Les applications sans service MPRIS contrôlable ou sans correspondance identifiable restent sans commandes. Plusieurs fenêtres ou onglets peuvent partager le même lecteur. Les commandes disponibles dépendent du lecteur et du contenu.

L’intégration utilise les composants internes de Dash to Panel. Une mise à jour de celui-ci peut nécessiter une adaptation.

## Développement sans déconnexion

Avec l’extension active, lance `./reload` depuis le dépôt. Au premier lancement, ouvre Looking Glass avec Alt+F2, saisis `lg`, valide puis colle la commande affichée par le script. Elle charge le dernier état préparé et surveille les prochaines demandes de rechargement. Utilise cette commande uniquement dans un dépôt de confiance, car le code s’exécute dans GNOME Shell.

Ensuite, l’agent lance `./reload` après ses modifications. Chaque appel copie les fichiers JavaScript et CSS dans un nouveau dossier sous `.reload/` pour éviter le cache des modules. Le message `OK build-…` confirme l’activation. Les versions préparées restent sur disque et les modules chargés restent en mémoire jusqu’à la fin de la session.

Désactiver l’extension arrête ce mode. La réactiver restaure le code de la session initiale. La version installée sur disque reste inchangée. Pour rendre les changements permanents, suis les étapes d’installation locale.
