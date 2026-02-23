const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');
const os = require('os');
const multer = require('multer');
const path = require('path');
const db = require('./db');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static('public'));

// ===== 画像アップロード設定 =====
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, path.join(__dirname, 'public', 'uploads'));
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
        cb(null, uniqueName);
    },
});
const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
    fileFilter: (req, file, cb) => {
        const allowed = /\.(jpg|jpeg|png|gif|webp|svg)$/i;
        if (allowed.test(path.extname(file.originalname))) {
            cb(null, true);
        } else {
            cb(new Error('画像ファイルのみアップロード可能です'));
        }
    },
});

// ===== ゲーム状態管理 =====
const gameState = {
    currentQuestionId: null,
    questionStartTime: null,
    phase: 'waiting', // waiting, question, result, ranking
    previousRanking: [],
};

// ===== ユーティリティ =====
function getLocalIP() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return 'localhost';
}

function calculateRanking(upToQuestionId) {
    const allQuestions = db.getAllQuestions();
    const targetQ = allQuestions.find(q => q.id === upToQuestionId);
    if (!targetQ) return [];

    const questionIds = allQuestions
        .filter(q => q.order_num <= targetQ.order_num)
        .map(q => q.id);

    const players = db.getAllPlayers();

    const ranking = players.map(player => {
        const stats = db.getPlayerStats(player.id, questionIds);
        return {
            playerId: player.id,
            playerName: player.name,
            correctCount: stats.correct_count,
            totalPoints: stats.total_points,
            totalTime: stats.total_time,
        };
    });

    // 正答数降順、合計時間昇順 -> ポイント降順、合計時間昇順
    ranking.sort((a, b) => {
        if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
        return a.totalTime - b.totalTime;
    });

    ranking.forEach((entry, index) => {
        entry.rank = index + 1;
    });

    return ranking;
}

function calculateRankChange(currentRanking) {
    const prevMap = {};
    gameState.previousRanking.forEach(entry => {
        prevMap[entry.playerId] = entry.rank;
    });

    return currentRanking.map(entry => ({
        ...entry,
        previousRank: prevMap[entry.playerId] || null,
        rankChange: prevMap[entry.playerId] ? prevMap[entry.playerId] - entry.rank : 0,
    }));
}

// ===== REST API: Settings =====
app.get('/api/settings', (req, res) => {
    res.json(db.getSettings());
});

app.post('/api/settings', (req, res) => {
    const settings = db.updateSettings(req.body);
    // 設定変更を即座に通知
    io.emit('settings-update', settings);
    res.json(settings);
});

// ===== REST API: Questions =====
app.get('/api/questions', (req, res) => {
    res.json(db.getAllQuestions());
});

app.post('/api/questions', (req, res) => {
    const { text, choice_a, choice_b, choice_c, choice_d, correct_answer, time_limit, image_a, image_b, image_c, image_d, image, points } = req.body;
    const question = db.addQuestion({ text, choice_a, choice_b, choice_c, choice_d, correct_answer, time_limit, image_a, image_b, image_c, image_d, image, points });
    res.json(question);
});

app.put('/api/questions/:id', (req, res) => {
    const { text, choice_a, choice_b, choice_c, choice_d, correct_answer, time_limit, image_a, image_b, image_c, image_d, image, points } = req.body;
    const question = db.updateQuestion(parseInt(req.params.id), { text, choice_a, choice_b, choice_c, choice_d, correct_answer, time_limit, image_a, image_b, image_c, image_d, image, points });
    res.json(question);
});

app.delete('/api/questions/:id', (req, res) => {
    db.deleteQuestion(parseInt(req.params.id));
    res.json({ success: true });
});

// ===== REST API: 画像アップロード =====
app.post('/api/upload', upload.single('image'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'ファイルがありません' });
    }
    const url = `/uploads/${req.file.filename}`;
    res.json({ url });
});

// ===== REST API: Players =====
app.get('/api/players', (req, res) => {
    res.json(db.getAllPlayers());
});

app.post('/api/register', (req, res) => {
    const { name, playerId } = req.body;
    if (!name || name.trim() === '') {
        return res.status(400).json({ error: '名前を入力してください' });
    }

    if (playerId) {
        const existing = db.getPlayer(playerId);
        if (existing) return res.json(existing);
    }

    const id = playerId || uuidv4();
    try {
        const player = db.addPlayer(id, name.trim());
        io.emit('player-joined', { playerCount: db.getPlayerCount() });
        res.json(player);
    } catch (err) {
        res.status(500).json({ error: 'Registration failed' });
    }
});

// ===== REST API: QR Code =====
app.get('/api/qrcode', async (req, res) => {
    let url;
    if (process.env.RENDER || process.env.NODE_ENV === 'production') {
        // クラウド環境: リクエストのHostヘッダーから公開URLを生成
        const protocol = req.headers['x-forwarded-proto'] || 'https';
        const host = req.headers.host;
        url = `${protocol}://${host}`;
    } else {
        // ローカル環境: ローカルIPを使用
        const ip = getLocalIP();
        url = `http://${ip}:${PORT}`;
    }
    try {
        const qrDataUrl = await QRCode.toDataURL(url, { width: 400, margin: 2 });
        res.json({ url, qrDataUrl });
    } catch (err) {
        res.status(500).json({ error: 'QR generation failed' });
    }
});

// ===== REST API: Ranking =====
app.get('/api/ranking/:questionId', (req, res) => {
    const ranking = calculateRanking(parseInt(req.params.questionId));
    res.json(ranking);
});

// ===== REST API: Game Reset =====
app.post('/api/reset', (req, res) => {
    db.reset();
    gameState.currentQuestionId = null;
    gameState.questionStartTime = null;
    gameState.phase = 'waiting';
    gameState.previousRanking = [];
    io.emit('game-reset');
    res.json({ success: true });
});

// ===== Socket.IO =====
io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);

    // 接続時に現在の設定を送信
    socket.emit('settings-update', db.getSettings());

    socket.emit('game-state', {
        phase: gameState.phase,
        currentQuestionId: gameState.currentQuestionId,
    });

    // 管理者: 問題出題
    socket.on('start-question', (data) => {
        const question = db.getQuestion(data.questionId);
        if (!question) return;

        gameState.currentQuestionId = question.id;
        gameState.questionStartTime = Date.now();
        gameState.phase = 'question';

        io.emit('question-start', {
            questionId: question.id,
            text: question.text,
            image: question.image || null, // 追加
            points: question.points || 1, // 追加
            choices: {
                A: question.choice_a,
                B: question.choice_b,
                C: question.choice_c,
                D: question.choice_d,
            },
            images: {
                A: question.image_a || null,
                B: question.image_b || null,
                C: question.image_c || null,
                D: question.image_d || null,
            },
            timeLimit: question.time_limit,
        });

        // 初期投票分布を送信（全て0%）
        io.emit('vote-distribution-update', {
            questionId: question.id,
            distribution: db.getVoteDistribution(question.id),
        });
    });

    // 参加者: 回答送信
    socket.on('submit-answer', (data) => {
        const { playerId, questionId, answer } = data;
        if (gameState.phase !== 'question' || gameState.currentQuestionId !== questionId) return;

        const question = db.getQuestion(questionId);
        if (!question) return;

        // 重複回答チェック
        const existing = db.getAnswer(playerId, questionId);
        if (existing) return;

        const responseTime = Date.now() - gameState.questionStartTime;
        const isCorrect = answer === question.correct_answer;

        db.addAnswer({
            player_id: playerId,
            question_id: questionId,
            selected_answer: answer,
            is_correct: isCorrect,
            response_time_ms: responseTime,
        });

        // 回答済み人数を通知
        const answeredCount = db.getAnswerCountForQuestion(questionId);
        const totalPlayers = db.getPlayerCount();
        io.emit('answer-count-update', { answered: answeredCount, total: totalPlayers });

        // リアルタイム投票分布を全クライアントに通知
        const distribution = db.getVoteDistribution(questionId);
        io.emit('vote-distribution-update', {
            questionId,
            distribution,
        });

        socket.emit('answer-accepted', { questionId });
    });

    // 管理者: 結果表示
    socket.on('show-result', (data) => {
        const question = db.getQuestion(data.questionId);
        if (!question) return;

        // 手動正解指定があれば適用
        if (data.manualAnswer && ['A', 'B', 'C', 'D'].includes(data.manualAnswer)) {
            console.log(`Manual answer override for Q${question.id}: ${data.manualAnswer}`);
            // DB上の正解も更新（任意だが一貫性のため）
            db.updateQuestion(question.id, { correct_answer: data.manualAnswer });
            question.correct_answer = data.manualAnswer;

            // 回答の正誤を再判定
            db.updateAnswerCorrectness(question.id, data.manualAnswer);
        }

        gameState.phase = 'result';

        const answerStats = db.getAnswerStatsForQuestion(question.id);

        io.emit('result-show', {
            questionId: question.id,
            correctAnswer: question.correct_answer,
            points: question.points || 1,
            answerStats,
            choices: {
                A: question.choice_a,
                B: question.choice_b,
                C: question.choice_c,
                D: question.choice_d,
            },
            images: {
                A: question.image_a || null,
                B: question.image_b || null,
                C: question.image_c || null,
                D: question.image_d || null,
            },
        });
    });

    // 管理者: ランキング表示
    socket.on('show-ranking', (data) => {
        gameState.phase = 'ranking';
        const currentRanking = calculateRanking(data.questionId);
        const rankingWithChange = calculateRankChange(currentRanking);

        gameState.previousRanking = currentRanking;

        io.emit('ranking-show', {
            ranking: rankingWithChange,
            questionId: data.questionId,
        });
    });

    // 管理者: 待機画面に戻す
    socket.on('back-to-waiting', () => {
        gameState.phase = 'waiting';
        gameState.currentQuestionId = null;
        io.emit('back-to-waiting');
    });

    socket.on('disconnect', () => {
        console.log('Client disconnected:', socket.id);
    });
});

// ===== uploads ディレクトリの自動作成 =====
const fs = require('fs');
const uploadsDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

// ===== サーバー起動 =====
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    const ip = getLocalIP();
    console.log(`\n🎉 オールスター感謝祭 クイズシステム起動！`);
    console.log(`📱 参加者用: http://${ip}:${PORT}`);
    console.log(`🖥️  スクリーン: http://${ip}:${PORT}/screen`);
    console.log(`⚙️  管理画面: http://${ip}:${PORT}/admin`);
    console.log(`\nローカル: http://localhost:${PORT}\n`);
});
