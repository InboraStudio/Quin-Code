const fs = require('fs');

try {
    const data = fs.readFileSync('c:\\Users\\User\\Documents\\Quin Deck Beta\\Theme\\Alex\'s Dark Theme-color-theme.json', 'utf8');
    JSON.parse(data);
    console.log('✅ JSON is valid!');
} catch (e) {
    console.error('❌ JSON Error:', e.message);

    const match = e.message.match(/position (\d+)/);
    if (match) {
        const pos = parseInt(match[1]);
        const data = fs.readFileSync('c:\\Users\\User\\Documents\\Quin Deck Beta\\Theme\\Alex\'s Dark Theme-color-theme.json', 'utf8');

        // Find line number
        let line = 1;
        let charCount = 0;
        const lines = data.split('\n');

        for (let i = 0; i < lines.length; i++) {
            charCount += lines[i].length + 1; // +1 for newline
            if (charCount >= pos) {
                line = i + 1;
                console.log(`\nError at line ${line}:`);
                const start = Math.max(0, i - 2);
                const end = Math.min(lines.length - 1, i + 2);
                for (let j = start; j <= end; j++) {
                    const marker = j === i ? ' >>> ' : '     ';
                    console.log(`${marker}${j + 1}: ${lines[j]}`);
                }
                break;
            }
        }
    }
}
