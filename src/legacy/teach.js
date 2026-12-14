export class Teach {
  constructor() {
    this.askedByWidget = new Map();
    this.called = 0;
    this.total = 0;
  }

  async ask(widget, prediction, present) {
    const count = this.askedByWidget.get(widget) || 0;
    if (count >= 3) return null;
    this.askedByWidget.set(widget, count + 1);
    const choice = await present(prediction);
    if (choice == null) return null;
    const result = { choice, correct: choice === prediction.answer, prediction };
    this.total++;
    if (result.correct) this.called++;
    return result;
  }

  reconcile(result, happened) {
    const predicted = result.prediction.options[result.choice];
    const actual = result.prediction.options[result.prediction.answer];
    return `You predicted “${predicted}”. ${result.correct ? 'That was right.' : `The run showed “${actual}”.`} ${happened} Why: ${result.prediction.explanation}`;
  }

  line() {
    if (!this.total) return '';
    const noun = this.total === 1 ? 'outcome' : 'outcomes';
    return `You called ${this.called} of ${this.total} ${noun}.`;
  }
}
