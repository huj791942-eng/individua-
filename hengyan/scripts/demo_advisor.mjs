// 在命令行看一眼“今天该管什么”。数据全部虚构。
import { brief, importAll40 } from "../investor/index.mjs";
import { demoProfile, demoExport, demoPortfolio, demoJournal, TODAY } from "../fixtures/demo.mjs";
const b = brief({ profile: demoProfile(), companies: importAll40(demoExport()), log: demoJournal(), portfolio: demoPortfolio(), today: TODAY });
console.log(`${TODAY} 今天只看这 ${b.top.length} 件：`);
b.top.forEach((x, i) => console.log(` ${i + 1}. [${x.kind}] ${x.title}：${x.say}`));
console.log(`其余 ${b.rest.length} 件：${b.rest.map((x) => `${x.kind}·${x.title}`).join("；")}\n`);
for (const c of b.cards) console.log(`${c.company.name}：${c.verdict}\n   ${c.why}\n   只问一句：${c.question.ask}`);
console.log(`\n照镜子：${b.mirror.findings.map((f) => f.say).join("\n        ")}\n准确率：${b.mirror.calibration.say}`);
console.log(`我猜的规则（等你确认）：${b.mirror.proposals.map((p) => p.title).join("；") || "无"}`);
