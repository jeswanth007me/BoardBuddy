// Fixed QR version 6-L, byte mode. Two 68-byte blocks, 18 parity bytes each.
// The private HTTPS origin and invitation are ASCII. Never truncate a long URL.
function phoneMatrix(text) {
  if (text.length > 134 || /[^\x20-\x7e]/.test(text)) throw Error("Unsupported URL");
  const bytes = [64 | (text.length >> 4)];
  let carry = text.length << 4;
  for (const c of text) {
    const value = c.charCodeAt(0);
    bytes.push((carry & 255) | (value >> 4));
    carry = value << 4;
  }
  bytes.push(carry & 255);
  for (let pad = 0; bytes.length < 136; pad++) bytes.push(pad % 2 ? 17 : 236);

  function multiply(a, b) {
    let value = 0;
    while (b) {
      if (b & 1) value ^= a;
      b >>= 1;
      a = (a << 1) ^ (a & 128 ? 0x11d : 0);
    }
    return value;
  }
  let generator = [1];
  for (let i = 0, root = 1; i < 18; i++, root = multiply(root, 2)) {
    generator = [...generator, 0].map((x, j) => x ^ multiply(generator[j - 1] || 0, root));
  }
  const blocks = [0, 68].map(offset => {
    const data = bytes.slice(offset, offset + 68);
    const work = data.concat(Array(18).fill(0));
    for (let i = 0; i < 68; i++) {
      const coefficient = work[i];
      generator.forEach((g, j) => { work[i + j] ^= multiply(coefficient, g); });
    }
    return data.concat(work.slice(68));
  });
  const words = blocks[0].flatMap((x, i) => [x, blocks[1][i]]);
  const size = 41;
  const grid = Array.from({ length: size }, () => Array(size).fill(null));
  for (let i = 0; i < size; i++) grid[6][i] = grid[i][6] = i % 2 === 0;
  function target(x, y, radius) {
    for (let j = -radius; j <= radius; j++) {
      for (let i = -radius; i <= radius; i++) {
        const d = Math.max(Math.abs(i), Math.abs(j));
        if (grid[y+j]?.[x+i] !== undefined) {
          grid[y+j][x+i] = radius === 4 ? d === 3 || d <= 1 : d !== 1;
        }
      }
    }
  }
  target(3, 3, 4);
  target(37, 3, 4);
  target(3, 37, 4);
  target(34, 34, 2);
  // Format bits for error correction L and checkerboard mask 0.
  for (let i = 0; i < 15; i++) {
    const bit = Boolean(0x77c4 & (1 << i));
    grid[i < 6 ? i : i < 8 ? i + 1 : 26 + i][8] = bit;
    grid[8][i < 8 ? 40 - i : i === 8 ? 7 : 14 - i] = bit;
  }
  grid[33][8] = true;
  let index = 0, up = true;
  for (let right = 40; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let row = 0; row < size; row++) {
      const y = up ? 40 - row : row;
      for (const x of [right, right - 1]) {
        if (grid[y][x] !== null) continue;
        const bit = (words[index >> 3] >> (7 - index % 8)) & 1;
        grid[y][x] = Boolean(bit ^ ((x + y) % 2 === 0));
        index++;
      }
    }
    up = !up;
  }
  return grid;
}

function drawPhoneQR(canvas, invitation) {
  if (location.protocol !== "https:" || !/^[a-f0-9]{32}$/.test(invitation)) throw Error();
  const grid = phoneMatrix(location.origin + "/camera?invite=" + invitation);
  const ctx = canvas.getContext("2d");
  canvas.width = canvas.height = (grid.length + 8) * 6;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  grid.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) ctx.fillRect((x + 4) * 6, (y + 4) * 6, 6, 6);
  }));
  canvas.hidden = false;
}
