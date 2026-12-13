require('dotenv').config();

const app = require('./server/app');
const { porta } = require('./server/config');

app.listen(porta, () =>
  console.log(`NexoDoa API: http://127.0.0.1:${porta}`),
);
