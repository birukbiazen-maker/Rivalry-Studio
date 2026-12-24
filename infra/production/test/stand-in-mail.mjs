// Stands in for Resend's mail server in rehearsal.sh: encryption and the right key are required,
// as there. Every email it takes is printed, and goes nowhere.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { TLSSocket } from 'node:tls';

const own = { key: readFileSync('/certificate/key.pem'), cert: readFileSync('/certificate/cert.pem') };

function talk(socket, encrypted) {
  let buffer = '';
  let signedIn = false;
  let message = null;
  const say = (line) => socket.write(`${line}\r\n`);
  socket.on('error', () => {});
  const take = (chunk) => {
    buffer += chunk;
    for (let end; (end = buffer.indexOf('\r\n')) >= 0; ) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (message) {
        if (line !== '.') {
          message.push(line.replace(/^\./, '')); // a dot at the start of a line is sent twice
          continue;
        }
        const text = message.join('\n').replace(/=\n/g, '').replace(/((?:=[0-9A-F]{2})+)/g, (m) => Buffer.from(m.replaceAll('=', ''), 'hex').toString());
        console.log(`---- email\n${text}\n----`);
        message = null;
        say('250 taken');
      } else if (/^EHLO/i.test(line)) say(encrypted ? '250-stand-in\r\n250 AUTH PLAIN' : '250-stand-in\r\n250 STARTTLS');
      else if (/^STARTTLS/i.test(line) && !encrypted) {
        socket.off('data', take);
        say('220 go on');
        return talk(new TLSSocket(socket, { isServer: true, ...own }), true);
      } else if (/^AUTH PLAIN /i.test(line)) {
        const [, user, key] = Buffer.from(line.slice(11), 'base64').toString().split('\0');
        signedIn = encrypted && user === 'resend' && key === process.env.KEY;
        say(signedIn ? '235 welcome' : '535 API key is invalid');
      } else if (/^MAIL|^RCPT/i.test(line)) say(signedIn ? '250 ok' : '530 sign in first');
      else if (/^DATA/i.test(line) && signedIn) {
        message = [];
        say('354 go on');
      } else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
      else say('250 ok');
    }
  };
  socket.on('data', take);
  return encrypted;
}

createServer((socket) => {
  talk(socket, false);
  socket.write('220 stand-in\r\n');
}).listen(2587);
