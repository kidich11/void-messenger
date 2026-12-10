const express = require('express');
const {createServer} = require('http');
const {Server} = require('socket.io');

const PORT = process.env.PORT || 3000;

const app = express();
const server = createServer(app);
const io = new Server(server);  

const connected_users = new Map();



app.use(express.static('client'));


app.get('/',(req,res)=>{
    res.send('Hello world')
})

io.on('connection',(socket)=>{
    let user_id = socket.id;

    console.log(` -- ${user_id} connected`)

    socket.on('chat message',(data) => {
        const {user_username,user_msg} = JSON.parse(data);
        console.log('MESSAGE!')
        io.emit('chat message', data)


    })

    socket.on('new user',(data) => {
        const {user_name,user_flag} = data;
        console.log('new user: ',user_name,user_flag)

        // карта ключуется по имени, поэтому при смене имени старая запись этого же
        // сокета осталась бы висеть дублем — убираем её до записи новой
        for (const [name,info] of connected_users){
            if (info.id === socket.id) connected_users.delete(name);
        }

        connected_users.set(user_name,{user:user_name,user_flag:user_flag || null,id:socket.id,createdAt:new Date()})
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



server.listen(PORT,'localhost',()=>{
    console.log(`Your server running at http://localhost:${PORT}`)
})
