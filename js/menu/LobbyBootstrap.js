import {LobbyController} from '../app/LobbyController.js';
const root=document.getElementById('menu-screen');
if(root?.querySelector('#lobby-canvas')){const lobby=new LobbyController(root);window.addEventListener('pagehide',()=>lobby.dispose(),{once:true});}
