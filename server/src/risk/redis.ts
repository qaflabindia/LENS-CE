import IORedis from 'ioredis';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

let connection: IORedis | null = null;

export const getRiskRedis = (): IORedis => {
    if (!connection) {
        connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });
    }
    return connection;
};

export const closeRiskRedis = (): void => {
    connection?.disconnect();
    connection = null;
};
