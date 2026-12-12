// Run after replacing the brand master. Ship the small static variant so
// app builds and deployments don't need the image encoder (Bun >= 1.3.14).
import { resolve } from "node:path";

const brand = resolve(import.meta.dir, "../public/brand");
const source = Bun.file(resolve(brand, "yingxue-mark-color.png"));
const bytes = await new Bun.Image(await source.bytes()).resize(144, 144).png().bytes();
await Bun.write(resolve(brand, "yingxue-mark-color-144.png"), bytes);
