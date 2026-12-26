import {LobbyController} from '../app/LobbyController.js';
const root=document.getElementById('menu-screen');
let lobby=null;
function mountLobby(){
    if(!root||root.hidden||lobby&&!lobby.disposed)return;
    lobby=new LobbyController(root);
}
function disposeLobby(){
    lobby?.dispose();
    lobby=null;
}
if(root&&!root.hidden)mountLobby();
window.addEventListener('treegrow:screenchange',event=>{
    if(event.detail?.screen==='menu')mountLobby();
});
window.addEventListener('pagehide',disposeLobby,{once:true});
