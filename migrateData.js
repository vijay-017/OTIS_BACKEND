/**
 * Migration Script: Copy all data from Satya Kiran's Org (Cluster0) 
 * to Vijaysankar's Org (vijaycluster)
 */

const { MongoClient } = require('mongodb');

// Source: Satya Kiran's Org - Cluster0
const SOURCE_URI = 'mongodb+srv://satyakiran299:Ganga%40299@cluster0.adk833m.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0';
const SOURCE_DB = 'Otis';

// Destination: Vijaysankar's Org - vijaycluster
// Using the connection string from Atlas. We need the correct password for user 'vijay'
const DEST_URI = 'mongodb+srv://vijay:vijay-017@vijaycluster.xnj2yqn.mongodb.net/?retryWrites=true&w=majority&appName=vijaycluster';
const DEST_DB = 'Otis';

async function migrateData() {
    let sourceClient, destClient;

    try {
        console.log('🔌 Connecting to SOURCE cluster (Satya Kiran\'s Org)...');
        sourceClient = new MongoClient(SOURCE_URI);
        await sourceClient.connect();
        console.log('✅ Connected to SOURCE cluster');

        console.log('🔌 Connecting to DESTINATION cluster (Vijaysankar\'s Org)...');
        destClient = new MongoClient(DEST_URI);
        await destClient.connect();
        console.log('✅ Connected to DESTINATION cluster');

        const sourceDb = sourceClient.db(SOURCE_DB);
        const destDb = destClient.db(DEST_DB);

        // Get all collections from source
        const collections = await sourceDb.listCollections().toArray();
        console.log(`\n📋 Found ${collections.length} collections to migrate:`);
        collections.forEach(c => console.log(`   - ${c.name}`));
        console.log('');

        let totalDocs = 0;

        for (const collInfo of collections) {
            const collName = collInfo.name;
            
            // Skip system collections
            if (collName.startsWith('system.')) {
                console.log(`⏭️  Skipping system collection: ${collName}`);
                continue;
            }

            const sourceColl = sourceDb.collection(collName);
            const destColl = destDb.collection(collName);

            // Count documents in source
            const count = await sourceColl.countDocuments();
            
            if (count === 0) {
                console.log(`📭 ${collName}: 0 documents (skipping)`);
                continue;
            }

            // Drop existing collection in destination (clean copy)
            try {
                await destColl.drop();
                console.log(`🗑️  Dropped existing '${collName}' in destination`);
            } catch (err) {
                // Collection might not exist, that's fine
            }

            // Get all documents from source
            const documents = await sourceColl.find({}).toArray();

            // Insert into destination
            if (documents.length > 0) {
                await destColl.insertMany(documents);
                totalDocs += documents.length;
                console.log(`✅ ${collName}: ${documents.length} documents copied`);
            }

            // Copy indexes
            const indexes = await sourceColl.indexes();
            for (const index of indexes) {
                if (index.name === '_id_') continue; // Skip default _id index
                try {
                    const { key, ...options } = index;
                    delete options.v;
                    delete options.ns;
                    await destColl.createIndex(key, options);
                    console.log(`   📌 Index '${index.name}' created on ${collName}`);
                } catch (err) {
                    console.log(`   ⚠️  Index '${index.name}' on ${collName}: ${err.message}`);
                }
            }
        }

        console.log(`\n🎉 Migration complete! ${totalDocs} total documents copied across ${collections.length} collections.`);
        console.log(`\n📝 New connection string for your .env:`);
        console.log(`MONGO_URI="mongodb+srv://vijay:vijay-017@vijaycluster.xnj2yqn.mongodb.net/Otis?retryWrites=true&w=majority&appName=vijaycluster"`);

    } catch (error) {
        console.error('❌ Migration failed:', error.message);
        if (error.message.includes('auth') || error.message.includes('Authentication')) {
            console.error('\n💡 The database user password might be wrong.');
            console.error('   Please check your database user credentials in MongoDB Atlas.');
            console.error('   Go to: Database Access → Edit user "vijay" → Update password');
        }
    } finally {
        if (sourceClient) await sourceClient.close();
        if (destClient) await destClient.close();
        console.log('\n🔒 Connections closed.');
    }
}

migrateData();
