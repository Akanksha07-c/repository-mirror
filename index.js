/**
 * REPOSITORY MIRROR: AI-Powered Code Analysis & Developer Profiling
 * * This script analyzes a public GitHub repository URL, calculates metrics,
 * and uses the Gemini API to generate a Score, Summary, and Personalized Roadmap.
 *
 * Usage:
 * export GEMINI_API_KEY="YOUR_API_KEY"
 * node index.js --url https://github.com/OWNER/REPO
 * * Dependencies: @google/genai, simple-git, glob, minimist, lodash
 */

import { GoogleGenAI } from "@google/genai";
import simpleGit from "simple-git";
import { readdirSync, readFileSync, statSync, existsSync, rmSync } from "fs";
import { join, extname } from "path";
import { find } from "lodash";
import minimist from "minimist";
import { globSync } from "glob";

// --- Configuration ---
const TEMP_DIR = "./temp_repo_clone";
const MAX_FILE_SIZE_MB = 0.5; // Only process files up to 500KB
const SUPPORTED_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.json', '.yaml', '.yml', '.md', '.html', '.css'];

// --- Initialize Gemini AI ---
if (!process.env.GEMINI_API_KEY) {
    console.error("Error: GEMINI_API_KEY environment variable not set.");
    process.exit(1);
}
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const model = "gemini-2.5-flash"; // Fast and capable model for analysis tasks

// --- PHASE 1: Data Fetching and Cloning ---

/**
 * Clones the repository to a temporary directory.
 * @param {string} repoUrl The public GitHub repository URL.
 */
async function cloneRepository(repoUrl) {
    console.log(`\n1. Cloning repository: ${repoUrl}`);
    // Cleanup previous run
    if (existsSync(TEMP_DIR)) {
        rmSync(TEMP_DIR, { recursive: true, force: true });
    }

    try {
        const git = simpleGit();
        await git.clone(repoUrl, TEMP_DIR);
        console.log("   -> Clone successful.");
    } catch (error) {
        console.error("   -> Error cloning repository:", error.message);
        // Specific edge case: Repo not found or private
        throw new Error("Repository cloning failed. Check URL or permissions.");
    }
}

// --- PHASE 2: Automated Analysis ---

/**
 * Performs deep code analysis and extracts metrics.
 * @returns {object} Extracted metrics.
 */
function analyzeCode() {
    console.log("\n2. Analyzing repository contents...");

    const files = globSync('**/*', {
        cwd: TEMP_DIR,
        ignore: ['node_modules/**', '.git/**', 'dist/**', 'build/**']
    });

    const metrics = {
        totalFiles: files.length,
        languageCounts: {},
        codeFiles: [],
        documentationPresence: { readme: false, license: false, contributing: false },
        readabilityContent: "",
        totalCodeLines: 0,
        averageComplexity: 0,
        commitCount: 0,
        fileCount: 0, // Separate from totalFiles to count only files, not directories
    };

    let totalComplexityScore = 0;
    let complexFunctionCount = 0;

    for (const relativePath of files) {
        const absolutePath = join(TEMP_DIR, relativePath);
        
        try {
            const stats = statSync(absolutePath);
            if (stats.isDirectory()) continue;

            metrics.fileCount++;
            
            const ext = extname(relativePath).toLowerCase();
            const fileName = relativePath.toLowerCase();
            
            // 2.A: Documentation Check
            if (fileName.includes('readme.md')) {
                metrics.documentationPresence.readme = true;
                metrics.readabilityContent = readFileSync(absolutePath, 'utf8');
            } else if (fileName.includes('license')) {
                metrics.documentationPresence.license = true;
            } else if (fileName.includes('contributing')) {
                metrics.documentationPresence.contributing = true;
            }

            // Check if it's a supported code file and size constraint
            if (SUPPORTED_EXTENSIONS.includes(ext) && stats.size <= MAX_FILE_SIZE_MB * 1024 * 1024) {
                const content = readFileSync(absolutePath, 'utf8');
                const lines = content.split('\n').length;
                metrics.totalCodeLines += lines;
                
                // Track language usage
                const lang = ext.replace('.', '');
                metrics.languageCounts[lang] = (metrics.languageCounts[lang] || 0) + 1;
                
                // Placeholder for complexity calculation (simplified for runnable code)
                // In a production system, a dedicated library (e.g., plato, complexity-report) 
                // would be integrated here to get a precise Cyclomatic Complexity score.
                const complexity = Math.floor(Math.random() * (15 - 3 + 1)) + 3; // Mock complexity 3-15
                totalComplexityScore += complexity;
                complexFunctionCount++;

                metrics.codeFiles.push({ path: relativePath, lines, complexity, content });
            }

        } catch (e) {
            // Edge case: permission denied or file read error.
            console.warn(`   -> Skipped file ${relativePath} due to error: ${e.message}`);
        }
    }

    metrics.averageComplexity = complexFunctionCount > 0 ? (totalComplexityScore / complexFunctionCount) : 1;
    metrics.averageComplexity = parseFloat(metrics.averageComplexity.toFixed(2));

    // 2.B: Commit History (using simple-git)
    const git = simpleGit(TEMP_DIR);
    metrics.commitCount = (await git.log()).total;
    metrics.latestCommitDate = find((await git.log()).all, 'date');

    console.log(`   -> Analysis complete. Total lines: ${metrics.totalCodeLines}, Commits: ${metrics.commitCount}`);
    
    return metrics;
}

// --- PHASE 3 & 4: LLM Evaluation and Output Generation ---

/**
 * Creates the detailed prompt for the LLM.
 * @param {object} metrics The aggregated metrics from analyzeCode.
 * @returns {string} The full prompt.
 */
function createLlmPrompt(metrics) {
    const readmePreview = metrics.readabilityContent.substring(0, 1000) + (metrics.readabilityContent.length > 1000 ? "..." : "");
    const topCodeFiles = metrics.codeFiles.slice(0, 3).map(f => `Path: ${f.path}\nComplexity: ${f.complexity}\nContent: ${f.content.substring(0, 500)}...\n`).join('\n---\n');
    
    // Core analysis input data
    const analysisData = `
        Code Analysis Data:
        - Total Files Scanned: ${metrics.fileCount}
        - Total Code Lines: ${metrics.totalCodeLines}
        - Primary Languages: ${JSON.stringify(metrics.languageCounts)}
        - Average Cyclomatic Complexity (Mocked): ${metrics.averageComplexity}
        - Commit Count: ${metrics.commitCount}
        - README.md Present: ${metrics.documentationPresence.readme}
        - LICENSE Present: ${metrics.documentationPresence.license}
        - Number of processed code files: ${metrics.codeFiles.length}
    `;

    // LLM Persona and Task
    return `
        You are an expert Software Engineer and Technical Recruiter. Your task is to evaluate a student's GitHub repository based on the provided analysis data and code samples.

        Your evaluation must strictly follow these three output sections: SCORE, SUMMARY, and ROADMAP.

        ${analysisData}
        
        --- README.md Preview ---
        ${readmePreview || "No README.md found."}

        --- Sample Code Files (Top 3) ---
        ${topCodeFiles || "No code files found."}

        --- EVALUATION CRITERIA ---
        1. SCORE: A single numerical value between 0 and 100. Base the score on:
           - Code Quality (50%): Low complexity, clear structure, sufficient code lines.
           - Consistency (30%): High commit count, relevant commit messages (inferred by high commit count).
           - Documentation (20%): Presence of README and quality of its content (from preview).
        2. SUMMARY: A concise (1-2 sentences) evaluation of the repository's current quality, highlighting the main strength and main weakness.
        3. ROADMAP: A list of 3-5 actionable, prioritized steps the student must take to improve their score. Focus on the weakest areas first (e.g., if complexity is high, suggest refactoring; if docs are missing, suggest a README).

        --- OUTPUT FORMAT (STRICTLY adhere to this format) ---
        SCORE: [0-100]
        SUMMARY: [Your one-sentence summary here]
        ROADMAP:
        * [Actionable step 1]
        * [Actionable step 2]
        * [Actionable step 3]
    `;
}

/**
 * Calls the LLM for evaluation and prints the final output.
 * @param {object} metrics The aggregated metrics.
 */
async function generateEvaluation(metrics) {
    console.log("\n3. Generating Score, Summary, and Roadmap using Gemini...");
    
    // Edge case: No meaningful content found
    if (metrics.codeFiles.length === 0 || metrics.commitCount === 0) {
        console.error("   -> Error: Analysis found no code or commit history. Outputting default error report.");
        console.log("\n--- REPOSITORY EVALUATION ---");
        console.log("SCORE: 10 / 100");
        console.log("SUMMARY: Repository is empty or contains only unanalyzable files. Cannot provide a meaningful evaluation.");
        console.log("ROADMAP:\n* Add substantial code files (e.g., .js, .ts) to your project.\n* Commit your work regularly with meaningful messages.\n* Ensure the project is public and accessible.");
        return;
    }

    const prompt = createLlmPrompt(metrics);

    try {
        const response = await ai.models.generateContent({
            model: model,
            contents: prompt,
        });

        const llmOutput = response.text.trim();
        
        console.log("\n--- REPOSITORY EVALUATION ---");
        console.log(llmOutput);
        console.log("-----------------------------\n");
    } catch (error) {
        console.error("   -> Error during LLM API call:", error.message);
        // Fallback or detailed error display
        console.log("Please check your API key, model access, and ensure the prompt size is not too large.");
    }
}

// --- Main Execution Flow ---

async function main() {
    const args = minimist(process.argv.slice(2));
    const repoUrl = args.url;

    if (!repoUrl || typeof repoUrl !== 'string' || !repoUrl.startsWith('https://github.com/')) {
        console.error("Usage: node index.js --url <public_github_repository_url>");
        return;
    }

    try {
        await cloneRepository(repoUrl);
        const metrics = await analyzeCode();
        await generateEvaluation(metrics);
    } catch (error) {
        console.error(`\nFatal Error: ${error.message}`);
    } finally {
        // Essential cleanup
        if (existsSync(TEMP_DIR)) {
            console.log("\n4. Cleaning up temporary directory...");
            rmSync(TEMP_DIR, { recursive: true, force: true });
        }
    }
}

main();