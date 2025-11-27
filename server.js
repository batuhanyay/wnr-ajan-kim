const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const wordData = require('./words');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

let players = []; // { id, name, score, role, vote }
let gameStarted = false;
let currentTurnIndex = 0;
let currentRound = 1;
let maxRounds = 3; // Varsayılan tur sayısı
let currentCategory = "";
let currentWord = "";
let spyId = null;
let clues = []; // { player, text }

// PUANLAMA LOGIC'i
function calculateScores(spyWins, spyGuessedWord, votingResult) {
    // votingResult: { spyVotedCount, maxVotesReceivedByInnocent }
    // spyWins: Ajan kazandı mı?
    
    // Tabloya göre mantık:
    // 1. Hain kazanırsa (oylamadan kurtuldu veya yakalandı ama kelimeyi bildi): +4 Hain
    // 2. Masumlar kazanırsa (Hain yakalandı VE kelimeyi bilemedi): +1 Herkes, +2 Haini bulanlar
    // 3. Eşitlik: +2 Hain, +1 Haine oy veren masumlar
    // 4. Hain kazandı ama doğru oy veren masumlar (Hain yakalandı ama kelimeyi bildi): +1 doğru oy verenler

    let spy = players.find(p => p.role === 'spy');
    let innocents = players.filter(p => p.role !== 'spy');
    let spyVoters = innocents.filter(p => p.vote === spy.id);

    if (spyWins) {
        spy.score += 4;
        if (spyGuessedWord) {
             // Hain yakalandı ama kelimeyi bildi. Haine oy veren masumlara +1
             spyVoters.forEach(p => p.score += 1);
        }
    } else {
        // Hain kaybetti (Yakalandı ve kelimeyi bilemedi)
        // Her masuma +1
        innocents.forEach(p => p.score += 1);
        // Haini doğru oylayanlara ekstra +2
        spyVoters.forEach(p => p.score += 2);
    }
}

io.on('connection', (socket) => {
    console.log('Bir kullanıcı bağlandı:', socket.id);

    socket.on('login', (username) => {
        if (gameStarted) {
            socket.emit('error', 'Oyun şu an devam ediyor, sonra gel.');
            return;
        }
        players.push({
            id: socket.id,
            name: username,
            score: 0,
            role: 'innocent',
            vote: null
        });
        io.emit('updatePlayerList', players);
    });

    socket.on('startGame', (settings) => {
        if (players.length < 3) return; // En az 3 kişi olsun
        maxRounds = parseInt(settings.rounds) || 3;
        gameStarted = true;
        currentRound = 1;
        clues = [];
        
        // Rolleri Dağıt
        players.forEach(p => p.role = 'innocent');
        const spyIndex = Math.floor(Math.random() * players.length);
        players[spyIndex].role = 'spy';
        spyId = players[spyIndex].id;

        // Kelime Seç
        const catIndex = Math.floor(Math.random() * wordData.length);
        const wordObj = wordData[catIndex];
        currentCategory = wordObj.category;
        currentWord = wordObj.words[Math.floor(Math.random() * wordObj.words.length)];

        // Sıralamayı Karıştır
        players.sort(() => Math.random() - 0.5);
        currentTurnIndex = 0;

        // Herkese rolünü gönder
        players.forEach(p => {
            io.to(p.id).emit('gameStartData', {
                role: p.role,
                category: currentCategory,
                word: p.role === 'spy' ? "???" : currentWord,
                players: players
            });
        });

        io.emit('newTurn', { player: players[currentTurnIndex], round: currentRound });
    });

    socket.on('sendClue', (clue) => {
        if (socket.id !== players[currentTurnIndex].id) return;

        clues.push({ name: players[currentTurnIndex].name, clue: clue });
        io.emit('clueLog', clues);

        currentTurnIndex++;
        if (currentTurnIndex >= players.length) {
            currentTurnIndex = 0;
            currentRound++;
        }

        if (currentRound > maxRounds) {
            io.emit('startVoting', players);
        } else {
            io.emit('newTurn', { player: players[currentTurnIndex], round: currentRound });
        }
    });

    socket.on('submitVote', (votedId) => {
        const player = players.find(p => p.id === socket.id);
        if(player) player.vote = votedId;

        // Herkes oy verdi mi?
        const votes = players.filter(p => p.vote !== null);
        if (votes.length === players.length) {
            // Oyları say
            let voteCounts = {};
            players.forEach(p => {
                if(p.vote) {
                    voteCounts[p.vote] = (voteCounts[p.vote] || 0) + 1;
                }
            });

            // En çok oy alanı bul
            let maxVotes = 0;
            let mostVotedPlayerId = null;
            let isTie = false;

            for (const [pid, count] of Object.entries(voteCounts)) {
                if (count > maxVotes) {
                    maxVotes = count;
                    mostVotedPlayerId = pid;
                    isTie = false;
                } else if (count === maxVotes) {
                    isTie = true;
                }
            }

            if (isTie) {
                // Eşitlik durumu: Hain +2, Haine oy verenler +1
                let spy = players.find(p => p.role === 'spy');
                spy.score += 2;
                players.filter(p => p.role !== 'spy' && p.vote === spy.id).forEach(p => p.score += 1);
                
                io.emit('gameOver', { 
                    winner: 'Berabere (Hain kazandı sayılır)', 
                    scores: players, 
                    spyName: spy.name,
                    word: currentWord 
                });
                resetGame();
            } else {
                if (mostVotedPlayerId === spyId) {
                    // Hain yakalandı! Haine tahmin hakkı ver.
                    io.emit('spyGuessPhase');
                } else {
                    // Masum yakıldı! Hain kazanır (+4).
                    calculateScores(true, false, null);
                    let spy = players.find(p => p.role === 'spy');
                    io.emit('gameOver', { 
                        winner: `Hain Kazandı! (${spy.name})`, 
                        scores: players, 
                        spyName: spy.name, 
                        word: currentWord 
                    });
                    resetGame();
                }
            }
        }
    });

    socket.on('spyGuessSubmit', (guess) => {
        // Basit string karşılaştırma (büyük küçük harf duyarsız)
        let isCorrect = guess.toLowerCase().trim() === currentWord.toLowerCase().trim();
        let spy = players.find(p => p.role === 'spy');
        
        if (isCorrect) {
            // Hain bildi (+4), doğru oylayan masumlar (+1)
            calculateScores(true, true, null);
            io.emit('gameOver', { 
                winner: `Hain Kelimeyi Bildi ve Kazandı! (${spy.name})`, 
                scores: players, 
                spyName: spy.name, 
                word: currentWord 
            });
        } else {
            // Hain bilemedi, Masumlar tam kazandı (+1 herkese, +2 haine atanlara)
            calculateScores(false, false, null);
            io.emit('gameOver', { 
                winner: 'Masumlar Kazandı!', 
                scores: players, 
                spyName: spy.name, 
                word: currentWord 
            });
        }
        resetGame();
    });

    socket.on('disconnect', () => {
        players = players.filter(p => p.id !== socket.id);
        io.emit('updatePlayerList', players);
        if (players.length === 0) resetGame();
    });
});

function resetGame() {
    gameStarted = false;
    players.forEach(p => {
        p.vote = null;
        p.role = null;
    });
    // Skorları sıfırlamıyoruz, oyun serisi devam etsin diye.
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Sunucu çalışıyor: http://localhost:${PORT}`);
});