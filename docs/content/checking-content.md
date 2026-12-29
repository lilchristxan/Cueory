# How to check your lesson files

Before you upload or share new lesson files, check them on your computer so any missing columns, typos, or formatting mistakes show up in plain English.

1. **Open Terminal in your Cueory folder and turn on Node.** Copy and run this first:

   ```sh
   export PATH=~/.local/node/bin:$PATH
   ```

2. **Check one file or a whole folder.** Replace `<path>` with the CSV file, JSON file, or folder you want to check:

   ```sh
   npm run check-content <path>
   ```

   For example:

   ```sh
   npm run check-content content
   npm run check-content path/to/cards.csv
   ```

   You can also drag a file or folder from Finder straight into Terminal after `npm run check-content ` to fill in its path automatically.

3. **Read any lines it asks you to fix.** If there is a problem, you will see one plain-English line for each mistake showing the file name, the spreadsheet row number (for CSV files), and what needs fixing — for example:

   ```text
   cards.csv row 14: the answer column is empty.
   ```

4. **Fix the file, save it, and check again.** If you are editing in Google Sheets or Excel, choose **Download / Save As -> Comma-separated values (.csv)**. Re-run step 2 until it prints `no problems found`. Keep draft and work-in-progress content outside the public repository.
