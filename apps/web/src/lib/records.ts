export function publicRecord<Row extends { userId: string }>(row: Row): Omit<Row, 'userId'> {
  const { userId, ...record } = row;
  return record;
}
