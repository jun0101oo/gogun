// Sparse matrix-vector products and a hard step activation. This runtime
// knows nothing about the game and never changes any parameter.
export function compile({activation, inputs, layers}) {
    if (activation!=="step_ge_zero") throw new TypeError("Expected threshold units");
    let columns=inputs;
    const matrices = layers.map(rows=>{
        const matrix = rows.map(({bias,w})=>{
            const keys=Object.keys(w);
            const indices=keys.map(k=>columns.indexOf(k));
            if (indices.includes(-1) || !Number.isFinite(bias) || !Object.values(w).every(Number.isFinite))
                throw new TypeError("Bad weight matrix");
            return {bias,indices,coefficients:keys.map(k=>w[k])};
        });
        columns=rows.map(r=>r.name);
        return {matrix, output:new Float64Array(rows.length)};
    });
    return vector=>{
        if (vector.length!==inputs.length) throw new RangeError("Bad input dimension");
        let x=vector;
        for (const {matrix,output} of matrices) {
            for (let i=0;i<matrix.length;i++) {
                const {bias,indices,coefficients}=matrix[i];
                let sum=bias;
                for (let j=0;j<indices.length;j++) sum+=coefficients[j]*x[indices[j]];
                output[i]=Number(sum>=0);
            }
            x=output;
        }
        return Array.from(x);
    };
}

// Only scalar readings and categorical one-hot encoding. No geometry,
// history, strategy or action thresholds in the observation adapter.
export function observe(raw) {
    const [frame,status] = raw;
    const [v,y,dy] = raw.slice(5,8);
    const enabled = raw[10], left = raw[12], tiles = raw.slice(13,19);
    return [+(frame===1),+(frame===21 && enabled===true),
        +(status==="run"),+(status==="jump"),+(status==="rope"),
        left??0,v??0,y??0,dy??0,...tiles.map(t=>+(t===2)),...tiles.map(t=>+(t===3))];
}
