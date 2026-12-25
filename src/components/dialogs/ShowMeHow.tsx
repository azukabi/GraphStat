// 0.34: the "Show me how" panel that sits at the foot of every analysis dialog.
import { useState } from 'react';
import { howTo } from '../../model/howTo';
import { findSample } from '../../model/gallery';
import { closeDialog } from '../../model/store';
import { openSample } from '../../actions';
import type { AnalysisType } from '../../model/types';

export function ShowMeHow({ type }: { type: AnalysisType }) {
  const [open, setOpen] = useState(false);
  const h = howTo(type);
  const sample = h.example ? findSample(h.example.sample) : undefined;

  return (
    <div className={`how-to${open ? ' open' : ''}`}>
      <button className="btn how-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Hide how' : 'Show me how'}
      </button>
      {open && (
        <div className="how-body">
          <p className="how-answers">{h.answers}</p>
          <h4>What it needs</h4>
          <p>{h.needs}</p>
          <h4>What to read first</h4>
          <ol>
            {h.look.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ol>
          <h4>Worth watching</h4>
          <ul>
            {h.watch.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
          {sample && (
            <>
              <h4>A worked example</h4>
              <p>
                {h.example?.label || sample.label}: {sample.description}
              </p>
              {h.example && h.example.expect.length > 0 && (
                <ul className="how-expect">
                  {h.example.expect.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              )}
              <button
                className="btn how-open-sample"
                onClick={() => {
                  closeDialog();
                  openSample(sample.id, true);
                }}
              >
                Open this example and run it
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
