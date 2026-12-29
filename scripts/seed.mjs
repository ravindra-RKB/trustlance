// Creates demo jobs on the local Anvil chain. Every job is marked with `demo: true` in its metadata, and the
// web app shows a "Demo" badge for it. Refuses to run on any other chain.
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  parseEther,
  parseUnits,
  stringToHex,
  zeroAddress,
} from "viem";
import { anvil } from "viem/chains";
import {
  disputeCourtAbi,
  escrowAbi,
  escrowFactoryAbi,
  mockRandomnessAbi,
  reputationAbi,
  testTokenAbi,
} from "../contracts/abi/generated.ts";
import { PERSONAS } from "./lib/personas.mjs";

const DAY = 86_400n;

/** @param {{ rpcUrl: string, deployment: any, jobs?: boolean }} options `jobs: false` only stakes jurors. */
export async function seed({ rpcUrl, deployment, jobs = true }) {
  const transport = http(rpcUrl);
  const reader = createPublicClient({ chain: anvil, transport, pollingInterval: 100 });
  const wallet = createWalletClient({ chain: anvil, transport });
  if ((await reader.getChainId()) !== anvil.id)
    throw new Error("The seed script only runs on Anvil (31337).");

  /** Simulates first, so a failure shows the contract error instead of a bare revert. */
  async function send(account, address, abi, functionName, args = [], value, gas) {
    const { request, result } = await reader.simulateContract({
      account,
      address,
      abi,
      functionName,
      args,
      value,
      gas,
    });
    const receipt = await reader.waitForTransactionReceipt({ hash: await wallet.writeContract(request) });
    if (receipt.status !== "success") throw new Error(`${functionName} reverted`);
    return result;
  }

  const { factory, court, reputation, randomness, stakeToken, stablecoin } = deployment;
  const { client, freelancer, jurors, secondClient, secondFreelancer } = PERSONAS;

  const stakePerCase = await reader.readContract({
    address: court,
    abi: disputeCourtAbi,
    functionName: "stakePerCase",
  });
  await Promise.all(
    jurors.map(async (juror) => {
      await send(juror, stakeToken, testTokenAbi, "faucet");
      await send(juror, stakeToken, testTokenAbi, "approve", [court, stakePerCase * 3n]);
      await send(juror, court, disputeCourtAbi, "stake", [stakePerCase * 3n]);
    }),
  );
  await Promise.all(
    [client, secondClient].map((account) => send(account, stablecoin, testTokenAbi, "faucet")),
  );
  if (!jobs) return;

  const feeBps = await reader.readContract({
    address: factory,
    abi: escrowFactoryAbi,
    functionName: "feeBps",
  });
  const { timestamp: now } = await reader.getBlock();

  async function createJob(from, { milestones, hire, token, days = 14n, ...metadata }) {
    const isToken = token === "usd";
    const amounts = milestones.map(([, amount]) => (isToken ? parseUnits(amount, 6) : parseEther(amount)));
    const total = amounts.reduce((sum, amount) => sum + amount, 0n);
    if (isToken) await send(from, stablecoin, testTokenAbi, "approve", [factory, total]);
    return send(
      from,
      factory,
      escrowFactoryAbi,
      "createJob",
      [
        {
          freelancer: hire ?? zeroAddress,
          token: isToken ? stablecoin : zeroAddress,
          reviewPeriod: 3 * Number(DAY),
          maxFeeBps: feeBps,
          amounts,
          deadlines: amounts.map((_, i) => now + BigInt(i + 1) * days * DAY),
          metadata: JSON.stringify({
            ...metadata,
            milestones: milestones.map(([title]) => title),
            demo: true,
          }),
        },
      ],
      isToken ? 0n : total,
    );
  }
  const accept = (job, from) => send(from, job, escrowAbi, "acceptJob");
  const submit = (job, from, id, link) =>
    send(from, job, escrowAbi, "submitWork", [id, link, keccak256(stringToHex(link))]);

  // 1. Finished and rated, so profiles have something real to show.
  const finished = await createJob(client, {
    title: "Icon set for a transit app",
    description:
      "24 line icons for stops, tickets and service alerts. SVG, one stroke weight, tested at 16 px.",
    category: "Design",
    skills: ["Icons", "SVG", "Figma"],
    hire: freelancer,
    milestones: [
      ["First 12 icons", "0.3"],
      ["Remaining 12 icons", "0.3"],
    ],
  });
  await accept(finished, freelancer);
  for (const id of [0n, 1n]) {
    await submit(finished, freelancer, id, `https://example.com/demo/transit-icons-${id + 1n}`);
    await send(client, finished, escrowAbi, "approve", [id]);
  }
  await send(client, reputation, reputationAbi, "rate", [
    finished,
    5,
    "Clear files, delivered two days early.",
  ]);
  await send(freelancer, reputation, reputationAbi, "rate", [finished, 5, "Precise brief and fast reviews."]);

  // 2. In progress: one milestone paid, one waiting for review.
  const active = await createJob(client, {
    title: "Booking page for a climbing gym",
    description: "A responsive booking page with a weekly timetable, waiting list and confirmation e-mail.",
    category: "Development",
    skills: ["Next.js", "TypeScript", "Accessibility"],
    hire: freelancer,
    milestones: [
      ["Timetable view", "0.8"],
      ["Booking form", "1.2"],
      ["E-mail confirmation", "0.5"],
    ],
  });
  await accept(active, freelancer);
  await submit(active, freelancer, 0n, "https://example.com/demo/gym-timetable");
  await send(client, active, escrowAbi, "approve", [0n]);
  await submit(active, freelancer, 1n, "https://example.com/demo/gym-booking-form");

  // 3. Disputed, with jurors drawn and both sides heard.
  const disputed = await createJob(secondClient, {
    title: "Product photos for a tea shop",
    description: "Ten product photos on a plain background, 3000 px wide, colour corrected.",
    category: "Other",
    skills: ["Photography", "Retouching"],
    hire: secondFreelancer,
    token: "usd",
    milestones: [["Ten edited photos", "600"]],
  });
  await accept(disputed, secondFreelancer);
  await submit(disputed, secondFreelancer, 0n, "https://example.com/demo/tea-photos");
  const fee = await reader.readContract({
    address: court,
    abi: disputeCourtAbi,
    functionName: "arbitrationFee",
  });
  const disputeId = await send(
    secondClient,
    disputed,
    escrowAbi,
    "openDispute",
    [0n, "Only seven of the ten photos were delivered, and two are out of focus."],
    fee,
  );
  await send(secondFreelancer, disputed, escrowAbi, "submitEvidence", [
    0n,
    "Three products never arrived at my studio. I reported this on the second day and delivered everything I received.",
  ]);
  const { requestId } = await reader.readContract({
    address: court,
    abi: disputeCourtAbi,
    functionName: "getDispute",
    args: [disputeId],
  });
  // Fixed gas limit: the cost depends on the random number, which differs between estimate and execution.
  await send(PERSONAS.deployer, randomness, mockRandomnessAbi, "fulfill", [requestId], undefined, 1_500_000n);

  // 4. Invitation waiting for an answer.
  await createJob(secondClient, {
    title: "Edit a six-minute workshop video",
    description: "Cut 40 minutes of footage to six, add captions and a short title sequence.",
    category: "Video",
    skills: ["Premiere", "Captions"],
    hire: freelancer,
    token: "usd",
    milestones: [
      ["Rough cut", "250"],
      ["Final cut with captions", "350"],
    ],
  });

  // 5. Open jobs with applications.
  const open = await createJob(client, {
    title: "Landing page for a ceramics studio",
    description:
      "One page that shows the studio, the class calendar and a contact form. Copy and photos are ready. Please link one page you have built.",
    category: "Design",
    skills: ["Web design", "Tailwind"],
    milestones: [
      ["Design", "0.6"],
      ["Build", "0.9"],
    ],
  });
  await send(freelancer, open, escrowAbi, "applyForJob", [
    "I build small, fast sites for studios. I can start on Monday.",
  ]);
  await send(secondFreelancer, open, escrowAbi, "applyForJob", [
    "I shoot and design for makers, so I can also retouch the photos.",
  ]);
  await createJob(secondClient, {
    title: "Write onboarding e-mails for a budgeting app",
    description: "Five short e-mails for the first two weeks. Friendly, plain English, no jargon.",
    category: "Writing",
    skills: ["Copywriting", "E-mail"],
    token: "usd",
    milestones: [
      ["Outline and first e-mail", "150"],
      ["Remaining four e-mails", "450"],
    ],
  });
  await createJob(client, {
    title: "Fuzz tests for an ERC-4626 vault",
    description:
      "Write Foundry fuzz and invariant tests for a small vault, with a short report of any findings.",
    category: "Development",
    skills: ["Solidity", "Foundry", "Testing"],
    milestones: [
      ["Test plan", "0.4"],
      ["Test suite and report", "1.6"],
    ],
    days: 21n,
  });
}
