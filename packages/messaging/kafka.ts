import { OutboxService } from "@messaging/outbox.service";
import type { INestApplication } from "@nestjs/common";
import { type KafkaOptions, Transport } from "@nestjs/microservices";
import { log } from "@observability";
import { startTask, task } from "@resilience/worker";
import { type Consumer, type Kafka, logLevel, type Producer } from "kafkajs";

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
  let cleanup: Promise<PromiseSettledResult<void>[]> | undefined;

  return startTask(
    task("Kafka subscription", 1000, async () => {
      if (running || !outbox.topicsReady) return;
      await cleanup;
      try {
        await app.startAllMicroservices();
        const [, consumer, producer] = transport.unwrap<[Kafka, Consumer, Producer]>();
        consumer.on(consumer.events.CRASH, ({ payload }) => {
          if (payload.restart) return;
          log("error", "Kafka consumer stopped", { groupId, error: String(payload.error) });
          cleanup = Promise.allSettled([producer.disconnect()]);
          running = false;
        });
        running = true;
      } catch (error) {
        const [, consumer, producer] = transport.unwrap<[Kafka, Consumer, Producer]>();
        await Promise.allSettled([consumer?.disconnect(), producer?.disconnect()]);
        throw error;
      }
    }),
  );
}
