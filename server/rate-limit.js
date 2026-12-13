function criarLimitador({ db, janelaMs, maximo }) {
  if (!db) throw new Error('Banco SQLite é obrigatório para o rate limiting.');

  const buscar = db.prepare('SELECT quantidade,expira_em FROM rate_limit_buckets WHERE chave=?');
  const inserir = db.prepare('INSERT INTO rate_limit_buckets(chave,quantidade,expira_em) VALUES(?,?,?)');
  const atualizar = db.prepare('UPDATE rate_limit_buckets SET quantidade=?,expira_em=? WHERE chave=?');
  const removerExpirados = db.prepare('DELETE FROM rate_limit_buckets WHERE expira_em<=?');

  return (chave) => {
    const agora = Date.now();
    const atual = buscar.get(chave);

    removerExpirados.run(agora);

    if (!atual || atual.expira_em <= agora) {
      if (atual) atualizar.run(1, agora + janelaMs, chave);
      else inserir.run(chave, 1, agora + janelaMs);
      return { permitido: true, restante: maximo - 1 };
    }

    if (atual.quantidade >= maximo) {
      return {
        permitido: false,
        restante: 0,
        aguardarMs: atual.expira_em - agora,
      };
    }

    const quantidade = atual.quantidade + 1;
    atualizar.run(quantidade, atual.expira_em, chave);
    return { permitido: true, restante: maximo - quantidade };
  };
}

function chaveRequisicao(req, identificador = '') {
  const ip = req.ip || req.socket?.remoteAddress || 'desconhecido';
  return `${ip}:${identificador}`;
}

module.exports = {
  criarLimitador,
  chaveRequisicao,
};
