// Aaj ke mood par chhota sa sujhaav / motivation thought, mood
// calendar ke upar dikhta hai. Har mood ke 3 thought hain, din ke
// hisaab se badalte hain taaki roz wahi line na dikhe.

export interface MoodRecommendation {
  title: string;
  thought: string;
  suggestion: string;
}

const BY_LABEL: Record<string, MoodRecommendation[]> = {
  Happy: [
    { title: 'Keep this glow going', thought: 'Happiness grows when it is shared.', suggestion: 'Send a kind message to someone, or note one good thing in your journal.' },
    { title: 'A good day to build on', thought: 'Small wins add up to big change.', suggestion: 'Use this energy for one thing you have been putting off.' },
    { title: 'Smile, it suits you', thought: 'Joy is not a reward, it is fuel.', suggestion: 'Take a short walk and enjoy the moment fully.' },
  ],
  Good: [
    { title: 'Steady and strong', thought: 'A calm mind can handle almost anything.', suggestion: 'Keep the rhythm: water, a short stretch, and one small goal.' },
    { title: 'You are doing well', thought: 'Progress does not need to be loud.', suggestion: 'Write one thing you are grateful for today.' },
    { title: 'Keep it simple', thought: 'Good days are built from small good choices.', suggestion: 'Try a 3-minute gratitude note in the toolkit.' },
  ],
  Neutral: [
    { title: 'A blank page day', thought: 'Neutral is not empty, it is open.', suggestion: 'Add one small colour to the day: music, sunlight, or a short walk.' },
    { title: 'Gently forward', thought: 'You do not need a big reason to begin.', suggestion: 'Pick one tiny task and finish it, just for the satisfaction.' },
    { title: 'Notice something nice', thought: 'Attention turns ordinary moments warm.', suggestion: 'Look around and find three things you like right now.' },
  ],
  Sad: [
    { title: 'It is okay to feel low', thought: 'Bad days pass, and you do not have to carry this alone.', suggestion: 'Try slow breathing in the toolkit, or talk to a peer listener.' },
    { title: 'Be gentle with yourself', thought: 'You have survived every hard day so far.', suggestion: 'Step into sunlight for a few minutes and drink some water.' },
    { title: 'One small comfort', thought: 'Healing often starts with one kind minute.', suggestion: 'Listen to a song you love, or write what is on your mind in the journal.' },
  ],
  Angry: [
    { title: 'Pause before you react', thought: 'A short pause can save a long regret.', suggestion: 'Breathe out slowly ten times before you reply to anyone.' },
    { title: 'Cool the fire gently', thought: 'Anger is a signal, not a command.', suggestion: 'Walk away for five minutes and splash some water on your face.' },
    { title: 'You are in control', thought: 'Calm is also a kind of strength.', suggestion: 'Try the grounding exercise in the toolkit.' },
  ],
  Anxious: [
    { title: 'One breath at a time', thought: 'You only have to handle this moment, not the whole day.', suggestion: 'Name 5 things you can see, 4 you can touch, 3 you can hear.' },
    { title: 'Worries are not facts', thought: 'Most feared things never happen.', suggestion: 'Write the worry down, then write one small next step.' },
    { title: 'Slow down, you are safe', thought: 'A slow breath tells your body the danger has passed.', suggestion: 'Try box breathing in the toolkit for two minutes.' },
  ],
  Stressed: [
    { title: 'Unclench and reset', thought: 'Rest is also productive.', suggestion: 'Drop your shoulders, relax your jaw, and take five slow breaths.' },
    { title: 'One thing at a time', thought: 'You cannot do everything, but you can do the next thing.', suggestion: 'List your tasks and pick only the smallest first one.' },
    { title: 'Take a real break', thought: 'A tired mind makes everything look bigger.', suggestion: 'Step away from the screen for ten minutes.' },
  ],
  Tired: [
    { title: 'Rest is allowed', thought: 'You do not have to earn your rest.', suggestion: 'Close your eyes for a few minutes or take a short nap if you can.' },
    { title: 'Recharge gently', thought: 'Even the sun sets to rise again.', suggestion: 'Drink water, stretch lightly, and keep the evening light.' },
    { title: 'Slow is fine today', thought: 'Doing less today helps you do more tomorrow.', suggestion: 'Finish only what is truly needed, and sleep on time tonight.' },
  ],
};

const NO_MOOD: MoodRecommendation[] = [
  { title: 'How are you today?', thought: 'Naming your mood is the first step to feeling better.', suggestion: 'Check in with your mood when the next reminder comes.' },
  { title: 'A fresh day', thought: 'Every day is a new chance to feel a little better.', suggestion: 'Start with water, sunlight, and one deep breath.' },
  { title: 'You matter', thought: 'Taking a minute for yourself is never wasted.', suggestion: 'Try a short breathing or gratitude exercise in the toolkit.' },
];

const EMOJI_LABEL: Record<string, string> = {
  '😄': 'Happy', '🙂': 'Good', '😐': 'Neutral', '😔': 'Sad',
  '😡': 'Angry', '😰': 'Anxious', '😖': 'Stressed', '🥱': 'Tired',
};

export function moodRecommendation(
  labelOrEmoji: string | null | undefined,
  date: Date = new Date(),
): MoodRecommendation {
  const label = labelOrEmoji ? (EMOJI_LABEL[labelOrEmoji] ?? labelOrEmoji) : null;
  const list = (label && BY_LABEL[label]) || NO_MOOD;
  const dayNumber = Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000,
  );
  return list[Math.abs(dayNumber) % list.length];
}
