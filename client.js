const socket = io();

// Elementler
const loginScreen = document.getElementById('login-screen');
const gameScreen = document.getElementById('game-screen');
const votingScreen = document.getElementById('voting-screen');
const spyGuessScreen = document.getElementById('spy-guess-screen');
const resultScreen = document.getElementById('result-screen');

function login() {
    const username = document.getElementById('username').value;
    if (username) {
        socket.emit('login', username);
        document.getElementById('username').disabled = true;
    }
}

function startGame() {
    const rounds = document.getElementById('round-count').value;
    socket.emit('startGame', { rounds });
}

function sendClue() {
    const input = document.getElementById('clue-input');
    if (input.value) {
        socket.emit('sendClue', input.value);
        input.value = '';
    }
}

function submitSpyGuess() {
    const guess = document.getElementById('spy-guess-input').value;
    socket.emit('spyGuessSubmit', guess);
}

// Socket Olayları
socket.on('updatePlayerList', (players) => {
    const list = document.getElementById('player-list');
    list.innerHTML = players.map(p => `<li>${p.name} (Puan: ${p.score})</li>`).join('');
});

socket.on('gameStartData', (data) => {
    loginScreen.classList.add('hidden');
    gameScreen.classList.remove('hidden');
    
    document.getElementById('role-display').innerText = `Rolün: ${data.role === 'spy' ? '🕵️ AJAN' : '😇 MASUM'}`;
    document.getElementById('word-display').innerText = `Kategori: ${data.category} | Kelime: ${data.word}`;
});

socket.on('newTurn', (data) => {
    const myId = socket.id;
    const isMyTurn = data.player.id === myId;
    
    document.getElementById('waiting-msg').innerText = `Tur: ${data.round} | Sıra: ${data.player.name} oyuncusunda...`;
    
    if (isMyTurn) {
        document.getElementById('turn-controls').classList.remove('hidden');
        document.getElementById('waiting-msg').classList.add('hidden');
    } else {
        document.getElementById('turn-controls').classList.add('hidden');
        document.getElementById('waiting-msg').classList.remove('hidden');
    }
});

socket.on('clueLog', (clues) => {
    const history = document.getElementById('clue-history');
    history.innerHTML = clues.map(c => `<div class="li clue-item"><b>${c.name}:</b> ${c.clue}</div>`).join('');
});

socket.on('startVoting', (players) => {
    gameScreen.classList.add('hidden');
    votingScreen.classList.remove('hidden');
    
    const container = document.getElementById('vote-buttons');
    container.innerHTML = players
        .filter(p => p.id !== socket.id) // Kendine oy vereme
        .map(p => `<button class="vote-btn" onclick="socket.emit('submitVote', '${p.id}')">${p.name}'a Oy Ver</button>`)
        .join('');
});

socket.on('spyGuessPhase', () => {
    votingScreen.classList.add('hidden');
    // Eğer biz ajansak ekranı aç, değilsek bekleme mesajı göster
    // (Basitlik adına sadece ajanda açılıyor, diğerlerinde boş kalıyor şu an)
    // Bunu anlamak için rol kontrolü yapabiliriz ama sunucu zaten sadece ajandan event bekliyor.
    spyGuessScreen.classList.remove('hidden');
});

socket.on('gameOver', (data) => {
    gameScreen.classList.add('hidden');
    votingScreen.classList.add('hidden');
    spyGuessScreen.classList.add('hidden');
    resultScreen.classList.remove('hidden');

    document.getElementById('winner-text').innerText = data.winner;
    document.getElementById('reveal-word').innerText = data.word;
    document.getElementById('reveal-spy').innerText = data.spyName;

    const sb = document.getElementById('score-board');
    sb.innerHTML = data.scores.map(p => `<li>${p.name}: ${p.score} Puan</li>`).join('');
});