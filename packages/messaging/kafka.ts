import { periodic } from "@messaging/index";
import { OutboxService } from "@messaging/outbox.service";
import type { INestApplication } from "@nestjs/common";
import { type KafkaOptions, Transport } from "@nestjs/microservices";
import { type Consumer, logLevel, type Producer } from "kafkajs";

export function kafkaOptions(groupId: string): KafkaOptions {
  return {
    transport: Transport.KAFKA,
    options: {
      client: {
        clientId: groupId,
        brokers: (process.env.KAFKA_BROKERS ?? "localhost:9092").split(","),
        connectionTimeout: 2000,
        requestTimeout: 3000,
        retry: { retries: 2 },
        logLevel: logLevel.WARN,
      },
      // Preserve the offsets of the original KafkaJS consumers.
      postfixId: "",
      consumer: { groupId, allowAutoTopicCreation: false },
      subscribe: { fromBeginning: true },
      parser: { keepBinary: true },
    },
  };
}

export function connectKafka(app: INestApplication, groupId: string) {
  const transport = app.connectMicroservice<KafkaOptions>(kafkaOptions(groupId));
  const outbox = app.get(OutboxService);
  let running = false;
  // HTTP and the transactional outbox must remain available during a broker outage.
  return periodic("Kafka subscription failed", 1000, async () => {
    if (running || !outbox.topicsReady) return;
    try {
      await app.startAllMicroservices();
      running = true;
    } catch (error) {
      const [, consumer, producer] = transport.unwrap<[unknown, Consumer, Producer]>();
      await Promise.allSettled([consumer?.disconnect(), producer?.disconnect()]);
      throw error;
    }
  });
}
