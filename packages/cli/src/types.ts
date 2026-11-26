export type TaskParamBase = Record<string, any>;

export type TaskParam = {

    modulesPath: string,

    /**
     * cloud provider package to use, any locally installed package can be used 
     * aws is an alias for @cloudnux/aws-cloud-provider
     * azure is an alias for @cloudnux/azure-cloud-provider
     * gcp is an alias for @cloudnux/gcp-cloud-provider 
     */
    cloudProvider: string,

    /**
     * Path to store the current environment build artifacts
     * @default '.nux/<environment>'
     */
    workingDir: string,

    /**
     * task title
     * @note: this is set by the task manager
     */
    title?: string;

    /**
     * environment name
     */
    environment: string,

    [key: string]: any;

}
export type TaskTitle = string | ((params: TaskParam) => string);

export type Task<TTaskParams extends TaskParamBase = any> = {
    title: string | ((params: TTaskParams) => string);
    action: (params: TTaskParams) => any | Promise<any>;
    skip?: (params: TTaskParams) => boolean;
}

export type TaskEntry<TTaskParams extends TaskParamBase = any> = {
    task: Task<TTaskParams>;
    children?: Task<TTaskParams>[];
}

export type Environment<TTaskParams extends TaskParamBase = any> = {
    /**
     * tasks to be executed for this environment
     */
    tasks: TaskEntry<TTaskParams>[],

    /**
     * watch task
     * if set, task will be executed and all logs will be routed to the watch view. 
     * This is useful for development environments where you want to see the logs in real-time
     * @note: process will not exit until error or ctrl+c is pressed
     * @default undefined
     */
    watch?: Task,
    /**
     * Local secrets file read by the local secrets service (develop environment):
     * a JSON object mapping secret names, the same names as in the cloud store,
     * to their values. Resolved relative to the directory the cli is invoked from.
     * Keep it out of version control.
     * @default "./.secrets.json" (develop)
     */
    secretsFile?: string,
    /**
     * Debug port for Node.js inspector
     * @default 9229
     */
    debugPort?: number,
    /**
     * additional parameters for this environment
     */
    [key: string]: any
}

export type Config<TTaskParams extends TaskParamBase = any> = {
    /**
     * Namespace prefix for all resources (lambdas, state keys, etc.)
     * @default the `name` of the package.json in the directory the cli is invoked from (set in defaults.ts)
     */
    namespace?: string,

    /**
     * glob Path to find all modules (package.json) having entrypoints
     * @default './packages/modules/**\/package.json'
    */
    modulesPath: string,

    /**
     * cloud provider package to use, any locally installed package can be used 
     * aws is an alias for @cloudnux/aws-cloud-provider
     * azure is an alias for @cloudnux/azure-cloud-provider
     * gcp is an alias for @cloudnux/gcp-cloud-provider 
     * @default 'aws'
     */
    cloudProvider: string,

    /**
     * Path to store the build artifacts for all environments
     * @default './.nux'
     */
    workingDir: string,

    /**
     * environment configuration with key as environment name and value as Environment
     * @default { develop: { tasks: [] }, prod: { tasks: [] } }
     */
    environments: Record<string, Environment<TTaskParams>>,

    /**
     * External packages to be used in the module build
     * @default: ["aws-sdk", "@aws-sdk/*"]
     */
    externalPackages: string[],

    /**
     * Service overrides: maps a service kind (e.g. "logger", "storage", "event-broker")
     * to the path of a module whose default export is a factory function for that service.
     * Paths are resolved relative to the directory the cli is invoked from.
     * @default undefined
     */
    services?: Record<string, string>,

    /**
     * Lifecycle hooks. Each value is the path of a module whose default export is the hook.
     * Paths are resolved relative to the directory the cli is invoked from.
     * @default undefined
     */
    hooks?: Hooks,

    /**
     * Other namespaces (separate repos / processes) this one can invoke locally:
     * maps a namespace to the base url of the dev server running it.
     * Only used by the local provider; on aws the lambda name `<namespace>_<module>` is used.
     * @example { billing: "http://localhost:3001" }
     * @default undefined
     */
    namespaces?: Record<string, string>,
}

export type Hooks = {
    /**
     * Runs once per function instance, before the module's code is loaded:
     * `export default async function coldStart(moduleName: string): Promise<void>`.
     * Use it to prepare the environment (e.g. load secrets into process.env).
     * On aws it runs in the Lambda init phase; locally it runs once per module
     * before the dev server loads that module. A thrown error fails the start.
     */
    coldStart?: string,
}

export type Args = {
    inputs: {
        env: string,
        module?: string
    },
    flags: {
        configFile: string | undefined
    }
}

export type AppProps = {
    config: Config,
    args: Args
}
//==================================================================
type Module = {
    id: string;
    name: string;
    endpoints: any[];
    data?: any;
}

export type TaskStatus = 'pending' | 'running' | 'completed' | 'error' | 'skipped';

export interface TaskState {
    id: string;
    title: string;
    status: TaskStatus;
    error?: string;
    children: string[];
    logs: any[];
    parentId?: string;
}
export interface TaskManagerStore {
    tasks: Record<string, TaskState>;
    currentTaskId: string | null;
    environment: string;
    isRunning: boolean;
    tasksCount: number;

    // Actions
    start: (config: Config, env: string) => Promise<void>;
    addTask: (task: { id: string, title: string, parentTaskId?: string }) => void;
    updateTaskStatus: (taskId: string, status: TaskStatus, error?: string) => void;
    addTaskLog: (taskId: string, log: any, data: any) => void;
}

//==================================================================
export interface Log {
    url: string;
    method: string;
    status: number;
    payload: any;
    time: Date;
}

export interface DevServerStore {
    isRunning: boolean;

    modules: Module[];
    //isWatching: boolean;
    //isListening: boolean;
    selectedModule: string | null;
    selectedEndpoint: any | null;
    port: string;
    host: string;
    logs: Array<any>; // Changed to Array<any> to allow any type of log
    pinoLogs: Array<any>; // Changed to Array<any> to allow any type of log

    //actions
    watch: (config: Config, env: string) => Promise<void>;

    addModule: (id: string, opts: any) => void;
    addRoute: (route: any) => void;
    addActionLog(id: string, data: any): void;
    addPinoLog(id: string, data: any): void;
    startListening: ({ host, port }: { host: string, port: string }) => void;

    // Navigations
    selectModule: (id: string) => void;
    selectEndpoint: (endpoint: any) => void;
    resetSelection: () => void; // New action to reset selections
}