export type ClockAngles = {
  hour: number;
  minute: number;
  second: number;
};

const pad = (value: number) => String(value).padStart(2, "0");

export const formatClockTime = (date: Date): string => {
  const hours = date.getHours();
  const hour12 = hours % 12 || 12;
  return `${hour12}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${hours >= 12 ? "PM" : "AM"}`;
};

export const clockAnglesFor = (date: Date): ClockAngles => {
  const second = date.getSeconds();
  const minute = date.getMinutes() + second / 60;
  const hour = (date.getHours() % 12) + minute / 60;
  return { hour: hour * 30, minute: minute * 6, second: second * 6 };
};
