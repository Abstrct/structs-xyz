/** Only the Academy and static page generator need the full quiz text. */
import type { Quiz } from './learn';

export const questions: Record<string, Omit<Quiz, 'answer'>> = {
  'ambits': { q: 'What hits aircraft?', choices: ['Weapons reaching air', 'Water-only weapons', 'Anything'], why: 'Aircraft occupy the air layer. Check whether the weapon can reach air, even when firing from land or water.' },
  'charge': { q: 'Your charge is 3 and a big shot needs 8. What do you do?', choices: ['Wait about 5 more blocks (a few seconds)', 'Fire anyway: charge can go below zero', 'Nothing. Charge never comes back'], why: 'Charge goes up by one every block. Five more blocks and you have 8.' },
  'guards': { q: 'Your Command Ship is being targeted. What can a guard do?', choices: ['Block shots aimed at it', 'Make it invisible forever', 'Refill its charge'], why: 'Guards block attacks on the unit they protect, and they take the damage themselves.' },
  'stealth': { q: 'Your Submersible is hidden in the water layer. Who can still target it?', choices: ['Only enemies in the water layer', 'Nobody, ever', 'Only enemies in space'], why: 'Stealth hides you from other layers, never from your own.' },
  'alpha': { q: 'What do you get when you refine ore?', choices: ['Alpha Matter', 'More ore', 'Charge'], why: 'Refineries turn raw ore into Alpha Matter.' },
  'risk': { q: 'Raiders are coming and you have 40 ore in your hold. Best move?', choices: ['Keep a refinery running to turn it into alpha', 'Leave it where it is', 'Mine even more ore first'], why: 'Raiders can only steal ore. Refining takes six days for each one, so never skip a day, and guard what is left.' },
  'power': { q: 'Your load is 9 kW and your capacity is 8 kW. What happens?', choices: ['You go offline until you fix it', 'Nothing at all', 'You get a free kilowatt'], why: 'Load above capacity means offline. Add capacity or switch something off.' },
  'scarcity': { q: 'The ore left in your planet reaches 0. What now?', choices: ['Explore to claim a new planet', 'Wait for the ore to grow back', 'Keep mining. It never runs out'], why: 'A spent planet has nothing left to mine. Explore for a fresh one.' },
  'unitprice': { q: 'Energy costs 0.5 alpha per kW per day. You need 2 kW for 3 days. What does it cost?', choices: ['3 alpha', '1.5 alpha', '6 alpha'], why: 'Multiply all three. 2 kW × 3 days × 0.5 alpha = 3 alpha.' },
  'banks': { q: 'Each token is worth 2 alpha. You convert 10 alpha. About how many tokens do you get, before fees?', choices: ['5', '20', '10'], why: '10 alpha ÷ 2 alpha per token = 5 tokens.' },
  'blocks': { q: 'About how often does a new block land?', choices: ['Every second or two', 'Once a day', 'Once a year'], why: 'A block lands every second or two, so charge builds up quickly.' },
  'hash': { q: 'Why does your computer “hash”?', choices: ['To solve a puzzle that proves work was done', 'To make the screen look cool', 'To send chat messages'], why: 'A solved hash puzzle is proof your computer did the work, so builds, mining steps and raids can finish.' },
  'ifthen': { q: 'A helper’s rule says “if alpha is above 2, send the rest home.” It has 5 alpha. What does it do?', choices: ['Sends 3 alpha home and keeps 2', 'Keeps all 5', 'Sends all 5 home'], why: 'Above 2 means anything over 2 goes home: 5 − 2 = 3.' },
  'readcode': { q: 'A raider helper’s planet still has ore, its machines are on and all its ships are built. Its meeting point is empty. Which line runs?', choices: ['sail("home")', 'explore()', 'sendHome(alpha − 2)'], why: 'Top to bottom, the first rule that fits wins. The planet, machine and build rules don’t fit, so the raider rule runs.' },
  'keys': { q: 'Someone in chat asks for your recovery phrase to “help” you. You…', choices: ['Never share it, with anyone', 'Share it if they seem nice', 'Share just half of it'], why: 'Nobody honest ever needs your phrase. Sharing it, even part of it, gives away control.' },
};
