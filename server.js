const express = require('express');
const {createServer} = require('http');
const {Server} = require('socket.io');

const PORT = process.env.PORT || 3000;

const app = express();
const server = createServer(app);
const io = new Server(server);  

const connected_users = new Map();

// история сообщений: id -> сообщение. Нужна, чтобы проверять авторство при правке
const messages = new Map();

const timeNow = () => new Date().toLocaleTimeString('ru-RU', {
    timeZone: 'Europe/Moscow',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
});

// клиент шлёт JSON-строку; объект тоже принимаем
const parsePayload = (raw) => {
    if (typeof raw !== 'string') return raw;
    try { return JSON.parse(raw); } catch { return null; }
};

// socket.id меняется при каждом реконнекте, поэтому авторство держим на
// постоянном clientId из sessionStorage. socket.id остаётся только для
// служебных нужд: список «в сети» и индикатор «печатает».
const socketClients = new Map(); // socket.id -> clientId



app.use(express.static('client'));


app.get('/',(req,res)=>{
    res.send('Hello world')
})

io.on('connection',(socket)=>{
    let user_id = socket.id;

    console.log(` -- ${user_id} connected`)

    // постоянный идентификатор автора для этого соединения
    const clientId = () => socketClients.get(socket.id) || socket.id;

    // данные пользователя из серверного реестра, а не из присланного клиентом
    const currentUser = () => {
        for (const [, info] of connected_users){
            if (info.id === socket.id) return info;
        }
        return null;
    }

    socket.on('chat message',(data) => {
        const payload = parsePayload(data);
        if (!payload) return;

        const text = String(payload.text || '').trim();
        if (!text) return;

        const me = currentUser();

        // authorId всегда берём у сокета: подставить чужое авторство нельзя
        // id от клиента принимаем только если он свободен: иначе присланный id
        // перезаписал бы чужое сообщение и увёл бы чужую правку
        let id = payload.id ? String(payload.id) : '';
        if (!id || messages.has(id)) id = `${clientId()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        const message = {
            id,
            authorId: clientId(),
            author: me ? me.user : String(payload.author || 'Гость'),
            flag: me ? me.user_flag : (payload.flag || null),
            text,
            reply: payload.reply || null,
            time: payload.time || timeNow(),
            edited: false
        };

        messages.set(message.id, message);
        io.emit('chat message', message)
    })

    // правка сообщения: только своего. Отказ сообщаем явно, иначе клиент
    // молча теряет правку и думает, что она сохранилась.
    socket.on('chat edit',(data) => {
        const payload = parsePayload(data);
        const id = payload ? String(payload.id || '') : '';

        const deny = (reason) => socket.emit('chat edit:denied', { id, reason });

        if (!payload || !id) return deny('not-found');

        const message = messages.get(id);
        if (!message) return deny('not-found');
        if (message.authorId !== clientId()) return deny('forbidden');

        const text = String(payload.text || '').trim();
        if (!text) return deny('empty');

        message.text = text;
        message.edited = true;

        io.emit('chat edit', message)
        socket.emit('chat edit:ok', { id: message.id });
    })

    socket.on('new user',(data) => {
        const {user_name,user_flag,clientId: rawClientId} = data;
        console.log('new user: ',user_name,user_flag)

        // постоянный id приходит от клиента; пустой/битый — откатываемся на socket.id
        const persistentId = (typeof rawClientId === 'string' && rawClientId.length >= 8)
            ? rawClientId
            : socket.id;
        socketClients.set(socket.id, persistentId);

        // карта ключуется по имени, поэтому при смене имени старая запись этого же
        // пользователя осталась бы висеть дублем — убираем её до записи новой.
        // Сверяем и по socket.id, и по постоянному clientId: после реконнекта
        // socket.id уже другой, а человек тот же.
        for (const [name,info] of connected_users){
            if (info.id === socket.id || info.clientId === persistentId) connected_users.delete(name);
        }

        connected_users.set(user_name,{user:user_name,user_flag:user_flag || null,id:socket.id,clientId:persistentId,createdAt:new Date()})
        io.emit("users:update",Array.from(connected_users.values()));

    })

    // вышел из чата — убираем из списка «в сети», иначе он висит вечно
    socket.on('disconnect',() => {
        for (const [name,info] of connected_users){
            if (info.id === socket.id) connected_users.delete(name);
        }

        socketClients.delete(socket.id);
        io.emit("users:update",Array.from(connected_users.values()));
    })

    // имя текущего пользователя по его сокету
    const currentUserName = () => {
        for (const [name,info] of connected_users){
            if (info.id === socket.id) return name;
        }
        return null;
    }

    // пересылаем остальным: этот пользователь начал печатать
    socket.on('typing',() => {
        const user_name = currentUserName();
        if (!user_name) return;

        socket.broadcast.emit('typing',{user_name});
    })

    // пересылаем остальным: этот пользователь закончил печатать
    socket.on('typing-stop',() => {
        const user_name = currentUserName();
        if (!user_name) return;

        socket.broadcast.emit('typing-stop',{user_name});
    })
})



server.listen(PORT,()=>{
    console.log(`Your server running at http://localhost:${PORT}`)
})
