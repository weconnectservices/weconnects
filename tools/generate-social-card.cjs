const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { writeFile } = require("node:fs/promises");
const { join } = require("node:path");

async function main() {
  const width = 1200;
  const height = 630;
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  const background = await loadImage(join(process.cwd(), "public", "og-ai-we-connect.png"));
  const logo = await loadImage(join(process.cwd(), "public", "logomax.png"));

  context.drawImage(background, 0, 0, width, height);

  const wash = context.createLinearGradient(0, 0, 850, 0);
  wash.addColorStop(0, "rgba(255,255,255,0.99)");
  wash.addColorStop(0.58, "rgba(255,255,255,0.94)");
  wash.addColorStop(1, "rgba(255,255,255,0.04)");
  context.fillStyle = wash;
  context.fillRect(0, 0, width, height);

  context.drawImage(logo, 66, 54, 260, 72);
  context.fillStyle = "#f3152f";
  context.font = "700 18px Arial";
  context.fillText("INTELLIGENT VOICE OPERATIONS", 72, 218);

  context.fillStyle = "#202d49";
  context.font = "700 54px Arial";
  context.fillText("Every conversation,", 68, 294);
  context.fillStyle = "#f3152f";
  context.fillText("connected intelligently.", 68, 359);

  context.fillStyle = "#66565b";
  context.font = "400 25px Arial";
  context.fillText("Multilingual AI calling, managed from", 72, 420);
  context.fillText("one focused workspace.", 72, 454);

  context.fillStyle = "#f3152f";
  context.beginPath();
  context.arc(79, 538, 5, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#806d73";
  context.font = "400 18px Arial";
  context.fillText("Voice agents  •  Call automation  •  Better conversations", 96, 545);

  await writeFile(join(process.cwd(), "public", "aiweconnect-social-v2.jpg"), canvas.toBuffer("image/jpeg", 88));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
