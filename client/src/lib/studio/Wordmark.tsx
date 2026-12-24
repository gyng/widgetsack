// The app's name. Its letters glitch in when Studio opens, and keep at it under the mouse.
import type { CSSProperties } from 'react';
import './Wordmark.css';

const NAME = 'widgetsack';

export const Wordmark = () => (
	<span className="st-name" aria-label={NAME} role="img">
		{[...NAME].map((letter, index) => (
			<span key={index} aria-hidden="true" style={{ '--i': index } as CSSProperties}>
				{letter}
			</span>
		))}
	</span>
);
