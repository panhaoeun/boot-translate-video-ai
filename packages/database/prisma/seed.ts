import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const voices = [
    {
      name: "Cinematic Male Narrator",
      description: "Deep, authoritative movie trailer voice",
      type: "PRESET" as const,
      prompt: "Cinematic male narrator",
      language: "en",
      isPublic: true,
    },
    {
      name: "British Female",
      description: "Elegant British accent",
      type: "PRESET" as const,
      prompt: "British female",
      language: "en",
      isPublic: true,
    },
    {
      name: "Podcast Host",
      description: "Warm conversational podcast voice",
      type: "PRESET" as const,
      prompt: "Podcast host",
      language: "en",
      isPublic: true,
    },
  ];

  for (const voice of voices) {
    await prisma.voice.upsert({
      where: { id: voice.name.toLowerCase().replace(/\s+/g, "-") },
      update: {},
      create: {
        id: voice.name.toLowerCase().replace(/\s+/g, "-"),
        ...voice,
      },
    });
  }

  console.log("Seed completed: preset voices created");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
