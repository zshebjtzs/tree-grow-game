import {LobbyController} from '../app/LobbyController.js';

const root = document.getElementById('menu-screen');
let lobby = null;
let previousScreen = null;

function mountLobby({returning=false}={}) {
    if (!root || root.hidden || (lobby && !lobby.disposed)) return;
    if (!globalThis.TreeGrowApp) return;
    lobby = new LobbyController(root,{returning});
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
    const nextScreen=event.detail?.screen;
    if(nextScreen==='menu')mountLobby({returning:previousScreen!==null&&previousScreen!=='menu'});
    previousScreen=nextScreen||previousScreen;
});
window.addEventListener('pagehide', disposeLobby, { once: true });