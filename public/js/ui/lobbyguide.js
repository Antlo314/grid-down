// The open lobby's guide: a short tour of the lobby. Each card says what one part does while
// that part lights up, and the narrator reads the card out. main.js opens it by itself the first
// time someone lands in the lobby (a lobby link brings brand-new players straight there), and the
// i in the lobby's top bar opens it again.
//
// The narrator's lines are the same words the cards show. scripts/eleven/generate.mjs records
// lobbyLines() into lobby/<id>; set LOBBY_VOICED to true once those recordings are in
// public/assets/audio/lobby (until then the guide works without the voice).

import { spoken } from './narration.js';

export const LOBBY_VOICED = false;

// target: what lights up (a CSS selector; several matches light up as one box).
// place: where the card sits, when it matters.
export const LOBBY_STEPS = [
  { id: 'welcome', title: 'Welcome to the open lobby',
    text: 'Grid Down is a gift from <b>Lumen Labs</b>, free to play in open beta. This is where everyone playing meets up. Here\'s how it works.' },
  { id: 'people', target: '#st-people', title: 'Who\'s here',
    text: 'Everyone in the lobby right now. A gold heart by a name means they support the game. Tap the <b>share</b> button up top to bring your friends.' },
  { id: 'start', target: '[data-act="street-create"]', title: 'Start a game',
    text: 'Opens your own room. It shows up in the games list, so people here can join you. Add CPU crews if you want to start sooner.' },
  { id: 'games', target: '#st-games, .st-sub, #st-rooms', title: 'Join or watch',
    text: 'A green game is waiting for players: tap <b>Join</b>. An amber game is already going: tap <b>Watch</b> to look in.' },
  { id: 'chat', target: '.st-dock', place: 'top', title: 'Chat and talk',
    text: 'Lobby chat is down here. Say hi and find people to play with. Tap the <b>mic</b> to talk out loud with everyone else on it.' },
  { id: 'learn', target: '[data-act="lobby-guide"]', title: 'New to Grid Down?', last: true,
    text: 'Tap <b>How to play</b> to hear the rules, or take the <b>walkthrough</b>: two minutes on a practice board. Tap the <b>i</b> up top to see this again.' },
];

// [file under assets/audio, what the narrator says]: the card's title, then its text.
export const lobbyLines = () => LOBBY_STEPS.map((st) => [
  `lobby/${st.id}`,
  spoken(`${/[.?!]$/.test(st.title) ? st.title : `${st.title}.`} ${st.text}`),
]);
