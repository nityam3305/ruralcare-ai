function PriorityFilter({ selected, onSelect }) {
  const filters = [
    {
      name: "All",
      color: "bg-slate-900 text-white",
    },
    {
      name: "Critical",
      color: "bg-red-100 text-red-700",
    },
    {
      name: "Urgent",
      color: "bg-orange-100 text-orange-700",
    },
    {
      name: "Moderate",
      color: "bg-yellow-100 text-yellow-700",
    },
    {
      name: "Low",
      color: "bg-green-100 text-green-700",
    },
  ];

  return (
    <div className="mt-5 flex flex-wrap gap-3">
      {filters.map((filter) => (
        <button
          key={filter.name}
          onClick={() => onSelect(filter.name)}
          className={`rounded-full px-4 py-2 text-sm font-semibold transition-all duration-200 ${
            selected === filter.name
              ? filter.color + " shadow-md"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          {filter.name}
        </button>
      ))}
    </div>
  );
}

export default PriorityFilter;