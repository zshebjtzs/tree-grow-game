import {LobbyController} from '../app/LobbyController.js';

const root = document.getElementById('menu-screen');
let lobby = null;

function mountLobby() {
    if (!root || root.hidden || (lobby && !lobby.disposed)) return;
    if (!globalThis.TreeGrowApp) return;
    lobby = new LobbyController(root);
}

function disposeLobby() {
    lobby?.dispose();
    lobby = null;
}

function initializeLobby() {
    if (!globalThis.TreeGrowApp) return;
    mountLobby();
}

if (document.documentElement.dataset.treeGrowAppReady === 'true') {
    initializeLobby();
} else {
    window.addEventListener('treegrow:appready', initializeLobby, { once: true });
}

window.addEventListener('treegrow:screenchange', event => {
    if (event.detail?.screen === 'menu') mountLobby();
});
window.addEventListener('pagehide', disposeLobby, { once: true });