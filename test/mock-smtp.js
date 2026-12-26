// Minimal mock SMTP server for local testing (plain, no auth).
// Logs the envelope and message body instead of delivering mail.
const net = require('net');

const port = process.env.MOCK_SMTP_PORT || 2525;

function sendMailConversation(socket) {
  let state = 'command'; // command | data
  let buffer = '';

  socket.write('220 mock-smtp ESMTP ready\r\n');

  socket.on('data', (chunk) => {
    buffer += chunk.toString();

    while (true) {
      if (state === 'command') {
        const idx = buffer.indexOf('\r\n');
        if (idx === -1) return;
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);

        if (line.toUpperCase().startsWith('QUIT')) {
          socket.write('221 Bye\r\n');
          socket.end();
          return;
        }
        if (line.toUpperCase().startsWith('EHLO') || line.toUpperCase().startsWith('HELO')) {
          socket.write('250 mock-smtp Hello\r\n');
        } else if (line.toUpperCase().startsWith('MAIL FROM:')) {
          console.log('MAIL FROM:', line);
          socket.write('250 OK\r\n');
        } else if (line.toUpperCase().startsWith('RCPT TO:')) {
          console.log('RCPT TO:  ', line);
          socket.write('250 OK\r\n');
        } else if (line.toUpperCase().startsWith('DATA')) {
          state = 'data';
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else {
          socket.write('250 OK\r\n');
        }
      } else {
        // data mode: message ends with a lone dot
        const idx = buffer.indexOf('\r\n.\r\n');
        if (idx === -1) return;
        const body = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 4);
        state = 'command';
        socket.write('250 OK queued\r\n');
        console.log('---- MESSAGE BODY ----');
        console.log(body.trimEnd());
        console.log('----------------------');
      }
    }
  });

  socket.on('error', () => {}); // ignore client resets
}

net.createServer(sendMailConversation).listen(port, () => {
  console.log(`Mock SMTP listening on :${port}`);
});
