
/* 
  ----- Arquivo build_mc_tables.js -----

  Gera as tabelas de consulta do Marching Cubes (edgeTable e triTable) usadas
  por marchingCubes.js. As tabelas são calculadas quando o módulo é carregado,
  então a aplicação não depende de nenhum arquivo de tabelas pronto.

  Cada um dos 256 casos (combinações de cantos dentro/fora da superfície) é
  triangulado assim:
    1. Em cada face do cubo, um segmento liga os dois pontos de corte que
      isolam cada trecho de cantos internos da borda da face.
    2. Os segmentos das 6 faces formam laços fechados de arestas cortadas.
    3. Cada laço é dividido em triângulos em leque.
  Como a ligação em cada face depende só dos 4 cantos dela, duas células
  vizinhas sempre ligam a face comum da mesma forma, e a malha não tem buracos.

  Opcionalmente, as tabelas podem ser exportadas para um arquivo estático:
    node build_mc_tables.js [arquivo de saída]   (padrão: mc_tables.js)
*/


// Cantos da célula: (dx, dy, dz) em relação ao canto 0 (igual a marchingCubes.js)
export const CUBE_VERTICES = [
  [0, 0, 0], // 0
  [1, 0, 0], // 1
  [1, 1, 0], // 2
  [0, 1, 0], // 3
  [0, 0, 1], // 4
  [1, 0, 1], // 5
  [1, 1, 1], // 6
  [0, 1, 1], // 7
];

// Pares de cantos de cada uma das 12 arestas (igual a edgeConnections)
export const CUBE_EDGES = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

function edgeIndex(a, b) {
  return CUBE_EDGES.findIndex(
    ([p, q]) => (p === a && q === b) || (p === b && q === a),
  );
}

// As 6 faces do cubo, cada uma com seus 4 cantos em sentido anti-horário
// quando vista de fora da célula.
function buildFaces() {
  const faces = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const value of [0, 1]) {
      const [u, w] = [0, 1, 2].filter((a) => a !== axis);
      const corners = [0, 1, 2, 3, 4, 5, 6, 7].filter(
        (c) => CUBE_VERTICES[c][axis] === value,
      );
      const angle = (c) =>
        Math.atan2(CUBE_VERTICES[c][w] - 0.5, CUBE_VERTICES[c][u] - 0.5);
      corners.sort((a, b) => angle(a) - angle(b));

      // Confere a orientação pela normal (p1 - p0) x (p2 - p0)
      const [p0, p1, p2] = corners.slice(0, 3).map((c) => CUBE_VERTICES[c]);
      const d1 = p1.map((v, i) => v - p0[i]);
      const d2 = p2.map((v, i) => v - p0[i]);
      const normal = [
        d1[1] * d2[2] - d1[2] * d2[1],
        d1[2] * d2[0] - d1[0] * d2[2],
        d1[0] * d2[1] - d1[1] * d2[0],
      ];
      const outward = value === 1 ? 1 : -1;
      if (normal[axis] * outward < 0) corners.reverse();

      faces.push(corners);
    }
  }
  return faces;
}

const FACES = buildFaces();

// Triangula um caso (máscara de 8 bits: bit c = 1 se o canto c está dentro, F < 0).
// Devolve uma lista de índices de aresta, 3 por triângulo.
export function triangulateCase(mask) {
  const inside = (c) => (mask >> c) & 1;

  // next[e] = aresta seguinte no laço que passa pela aresta cortada e
  const next = new Map();

  for (const face of FACES) {
    // Percorre a borda da face no sentido anti-horário. Cada trecho de cantos
    // internos começa numa "entrada" (fora -> dentro) e termina numa "saída"
    // (dentro -> fora); o segmento liga essas duas arestas. Em faces ambíguas
    // (dois cantos internos em diagonal) isso separa os cantos internos.
    for (let k = 0; k < 4; k++) {
      const a = face[k];
      const b = face[(k + 1) % 4];
      if (inside(a) || !inside(b)) continue;

      let j = (k + 1) % 4;
      while (inside(face[(j + 1) % 4])) j = (j + 1) % 4;

      const entry = edgeIndex(a, b);
      const exit = edgeIndex(face[j], face[(j + 1) % 4]);
      next.set(entry, exit);
    }
  }

  // Cada aresta cortada é entrada em uma face e saída na face vizinha,
  // então os segmentos se encadeiam em laços fechados.
  const tris = [];
  const visited = new Set();
  for (const start of next.keys()) {
    if (visited.has(start)) continue;

    const loop = [];
    let e = start;
    while (!visited.has(e)) {
      visited.add(e);
      loop.push(e);
      e = next.get(e);
    }

    // Triangulação em leque. Na ordem (0, i+1, i), a normal de cada triângulo
    // aponta para dentro da superfície; marchingCubes.js lê cada trinca como
    // (e0, e2, e1), o que deixa a normal apontando para fora.
    for (let i = 1; i + 1 < loop.length; i++) {
      tris.push(loop[0], loop[i + 1], loop[i]);
    }
  }
  return tris;
}

// Monta as duas tabelas:
//   edgeTable: 256 inteiros; bit e ligado se a aresta e é cortada.
//   triTable:  256 x 16 inteiros; até 5 triângulos por caso, completados com -1.
export function buildTables() {
  const edgeTable = new Array(256).fill(0);
  const triTable = new Array(256 * 16).fill(-1);

  for (let mask = 0; mask < 256; mask++) {
    let edgeMask = 0;
    CUBE_EDGES.forEach(([a, b], e) => {
      if (((mask >> a) & 1) !== ((mask >> b) & 1)) edgeMask |= 1 << e;
    });
    edgeTable[mask] = edgeMask;

    const tris = triangulateCase(mask);
    if (tris.length > 15) {
      throw new Error(`Caso ${mask} gerou ${tris.length / 3} triângulos (máximo 5).`);
    }
    tris.forEach((e, i) => {
      triTable[mask * 16 + i] = e;
    });
  }

  return { edgeTable, triTable };
}

// Tabelas calculadas uma única vez, ao carregar o módulo.
export const { edgeTable, triTable } = buildTables();

// Execução pela linha de comando (Node): grava as tabelas em um arquivo estático.
// No navegador, `process` não existe e este trecho é ignorado.
if (typeof process !== "undefined" && process.argv?.[1]) {
  const { pathToFileURL, fileURLToPath } = await import("node:url");
  if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const { writeFileSync } = await import("node:fs");
    const { dirname, join, resolve } = await import("node:path");

    const out = process.argv[2]
      ? resolve(process.argv[2])
      : join(dirname(fileURLToPath(import.meta.url)), "mc_tables.js");

    writeFileSync(
      out,
      `export const edgeTable = [${edgeTable.join(",")}];\n` +
        `export const triTable = [${triTable.join(",")}];\n`,
    );
    console.log(`Tabelas gravadas em ${out}`);
  }
}
