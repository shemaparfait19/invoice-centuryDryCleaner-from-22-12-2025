// December only: the nav shows the festive logo (public/logo-christmas.png).
export const isChristmasSeason = (d = new Date()) => d.getMonth() === 11;
