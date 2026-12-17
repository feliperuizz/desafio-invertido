'use strict';
/**
 * Banco de palavras e frases. Cada modo sorteia da lista que combina com ele.
 * Para adicionar conteúdo, basta incluir itens nas listas.
 */

// Curtas e com sílabas marcantes: ficam engraçadas de trás para frente
const WORDS = [
  'abacaxi', 'banana', 'jacaré', 'pipoca', 'borboleta', 'helicóptero', 'paralelepípedo', 'tartaruga',
  'chocolate', 'geladeira', 'macarrão', 'travesseiro', 'brigadeiro', 'cachorro', 'elefante', 'girafa',
  'pernilongo', 'bicicleta', 'abacate', 'computador', 'melancia', 'jabuticaba', 'esqueleto', 'dinossauro',
  'churrasco', 'rinoceronte', 'pastel', 'sorvete', 'foguete', 'tamanduá', 'caramelo', 'liquidificador',
  'papagaio', 'coxinha', 'trampolim', 'hipopótamo', 'canguru', 'mortadela', 'gorgonzola', 'sabonete',
  'farofa', 'pinguim', 'amendoim', 'trovão', 'vassoura', 'cotonete', 'pamonha', 'caipirinha',
];

// Palavras difíceis de entender ou pronunciar
const HARD_WORDS = [
  'otorrinolaringologista', 'inconstitucionalissimamente', 'paralelepípedo', 'pneumoultramicroscopicossilicovulcanoconiótico',
  'excepcional', 'idiossincrasia', 'prestidigitador', 'otorrino', 'quinquagésimo', 'proparoxítona', 'ornitorrinco',
  'subsequente', 'anticonstitucional', 'desoxirribonucleico', 'esternocleidomastoideo', 'hipopotomonstrosesquipedaliofobia',
];

// Frases curtas e expressões
const PHRASES = [
  'o rato roeu a roupa do rei de roma', 'minha avó tem um jacaré de estimação', 'quem não tem cão caça com gato',
  'o pastel de vento voou pela janela', 'a vaca foi pro brejo dançar forró', 'o pinguim usou chinelo na praia',
  'meu cachorro sabe falar francês', 'o abacaxi está de óculos escuros', 'pão de queijo resolve tudo',
  'a girafa comprou um cachecol enorme', 'o sapo pulou dentro da sopa', 'hoje é dia de churrasco na laje',
  'o ônibus passou voando baixo', 'a geladeira está cantando de novo', 'o gato comeu minha lição de casa',
  'deu ruim no grupo da família', 'o vizinho tá tocando sanfona às três da manhã', 'cuidado com o degrau invisível',
  'a pizza chegou fria e sem queijo', 'o papagaio contou todos os segredos', 'acordei com o pé esquerdo e a meia trocada',
  'a sogra chegou sem avisar', 'o wifi caiu bem na hora do gol', 'tem um pombo me encarando',
  'o elefante entrou no elevador', 'a tartaruga ganhou a corrida de novo', 'meu tio jura que viu um disco voador',
  'o bolo de cenoura fugiu da cozinha', 'a professora deu prova surpresa', 'esqueci a senha do meu próprio celular',
];

const TONGUE_TWISTERS = [
  'três pratos de trigo para três tigres tristes', 'o peito do pé de pedro é preto',
  'a aranha arranha a rã, a rã arranha a aranha', 'num ninho de mafagafos há sete mafagafinhos',
  'o tempo perguntou pro tempo quanto tempo o tempo tem', 'sabia que o sabiá sabia assobiar',
  'a pia perto do pinto, o pinto perto da pia', 'bagre branco, branco bagre',
  'um tigre, dois tigres, três tigres', 'o rato roeu a rolha da garrafa de rum do rei da rússia',
  'farofa feita com muita farinha fofa faz uma fofoca feia',
];

const POOLS = {
  reverse: [...WORDS, ...WORDS, ...PHRASES.filter((p) => p.split(' ').length <= 5)],
  guess: [...PHRASES, ...TONGUE_TWISTERS, ...HARD_WORDS],
  telephone: [...PHRASES, ...TONGUE_TWISTERS],
  dub: [...PHRASES, ...WORDS],
  whatword: [...WORDS, ...HARD_WORDS],
};

/** Sorteia um item ainda não usado na sala (a sala guarda o histórico em `used`). */
function pick(mode, used) {
  const pool = [...new Set(POOLS[mode] || WORDS)];
  const fresh = pool.filter((w) => !used.has(w));
  const list = fresh.length ? fresh : pool;
  const text = list[Math.floor(Math.random() * list.length)];
  used.add(text);
  return { text, type: text.trim().includes(' ') ? 'phrase' : 'word' };
}

// Tema livre: quem grava escolhe a própria palavra dentro do tema
const THEMES = ['Comida', 'Animal', 'Filme ou série', 'Profissão', 'Lugar', 'Objeto da casa', 'Famoso', 'Esporte',
  'Marca', 'Música', 'Personagem', 'País', 'Fruta', 'Bebida', 'Doce', 'Parte do corpo', 'Brinquedo', 'Meio de transporte'];

function freeSecret(theme) {
  return { text: '', type: 'word', theme: theme || THEMES[Math.floor(Math.random() * THEMES.length)], free: true };
}

/** Texto escrito por quem grava: limpo e com tamanho limitado. */
function setFreeText(secret, text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (t.length < 2) throw new Error('Escreva a palavra que você vai falar.');
  secret.text = t;
  secret.type = t.includes(' ') ? 'phrase' : 'word';
}

module.exports = { pick, POOLS, THEMES, freeSecret, setFreeText };
